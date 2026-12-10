import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { generateResourceMeta } from '../resourceMeta.js';
import { claimRecoveryMutex } from '../system/recoveryMutex.js';
import type { SvgAssetSpec } from './controls.js';
import { SvgStoreError } from './model.js';
import {
  packTransparentSvgFrames,
  readSvgPlaybackDuration,
  withTransparentSvgFrames,
} from './render.js';
import { inspectSvgContent } from './svgInfo.js';
import { resolveActiveAnimationTimeline, type UrhoXSpriteExportOptions } from './tracksContract.js';

const MAX_ATLAS = 4096;
const MAX_FRAMES = 1200;
const MAX_BYTES = 256 * 1024 * 1024;
const NAME = /^(?!\.{1,2}$)[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,79}$/u;
const windowsDevice = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function stat(target: string): fs.Stats | undefined {
  return fs.lstatSync(target, { throwIfNoEntry: false });
}
function unsafe(): never {
  throw new SvgStoreError('精灵表目标须是已确认项目内 assets/ 下的普通目录。', 400, 'UNSAFE_PATH');
}

function assetDirectory(root: string, targetDir: string) {
  if (typeof targetDir !== 'string') unsafe();
  const parts = targetDir.trim().replace(/\\/g, '/').split('/');
  if (
    parts[0] !== 'assets' ||
    parts.length < 2 ||
    parts.length > 16 ||
    parts.some((part) => !NAME.test(part) || /[. ]$/.test(part) || windowsDevice.test(part))
  )
    unsafe();
  const dirs = parts.slice(0, -1);
  let parent = root;
  for (const part of dirs) {
    parent = path.join(parent, part);
    const info = stat(parent);
    if (info && !info.isDirectory()) unsafe();
  }
  const target = path.join(root, ...parts);
  return { assetDir: parts.join('/'), target, parent, parentParts: dirs };
}

function safeExisting(target: string, overwrite: boolean): boolean {
  const existing = stat(target);
  if (existing && !existing.isDirectory()) unsafe();
  if (existing && !overwrite)
    throw new SvgStoreError('目标精灵表目录已存在。请确认覆盖或换一个目标。', 409, 'TARGET_EXISTS');
  return Boolean(existing);
}

function numberOption(
  value: unknown,
  fallback: number,
  name: string,
  min: number,
  max: number
): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw new SvgStoreError(name + ' 超出支持范围。', 400, 'INVALID_ARGS');
  return value;
}

export function spriteFrameTimes(startMs: number, endMs: number, fps: number) {
  const duration = endMs - startMs;
  const count = Math.max(1, Math.ceil((duration * fps) / 1000 - 1e-10));
  if (!Number.isFinite(duration) || Math.round(duration) < 1 || count > MAX_FRAMES)
    throw new SvgStoreError('精灵表片段时长无效或帧数超限。', 400, 'INVALID_ARGS');
  return Array.from({ length: count }, (_, index) => {
    const offset = (index * 1000) / fps;
    const next = index + 1 === count ? duration : ((index + 1) * 1000) / fps;
    return { timeMs: startMs + offset, duration: Math.round(next) - Math.round(offset) };
  }).filter(({ duration }) => duration > 0);
}

function inventory(source: string, target?: string): string[] {
  let files = 0;
  let size = 0;
  const entries: string[] = [];
  const walk = (from: string, to: string | undefined, depth: number) => {
    if (depth > 24) unsafe();
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const child = path.join(from, entry.name);
      const destination = to && path.join(to, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        entries.push('d:' + path.relative(source, child));
        if (destination) fs.mkdirSync(destination);
        walk(child, destination, depth + 1);
      } else {
        const info = stat(child);
        if (!info?.isFile()) unsafe();
        size += info.size;
        if (++files > 5000 || size > MAX_BYTES)
          throw new SvgStoreError('现有目标目录过大，无法安全保留原有文件。', 413, 'STORAGE_LIMIT');
        entries.push(
          'f:' +
            path.relative(source, child) +
            ':' +
            info.size +
            ':' +
            info.mtimeMs +
            ':' +
            info.ino
        );
        if (destination) fs.copyFileSync(child, destination, fs.constants.COPYFILE_EXCL);
      }
    }
  };
  walk(source, target, 0);
  return entries.sort();
}

export async function exportUrhoXSpriteSheet(
  svg: string,
  spec: SvgAssetSpec | undefined,
  options: UrhoXSpriteExportOptions & {
    projectRoot: string;
    targetDir: string;
    overwrite?: boolean;
    animationId?: string;
  }
) {
  const root = fs.realpathSync(options.projectRoot);
  const requested = assetDirectory(root, options.targetDir);
  if (
    (options.overwrite !== undefined && typeof options.overwrite !== 'boolean') ||
    (options.writeMeta !== undefined && typeof options.writeMeta !== 'boolean')
  )
    throw new SvgStoreError('overwrite 和 writeMeta 必须是布尔值。', 400, 'INVALID_ARGS');
  safeExisting(requested.target, options.overwrite === true);
  const info = inspectSvgContent(svg, spec);
  spec = info.spec;
  const active = resolveActiveAnimationTimeline(spec, options.animationId);
  const timeline = active.timelineSpec;
  const fps = numberOption(
    options.fps,
    Math.min(120, Math.max(1, Math.round(active.fps ?? 30))),
    'fps',
    1,
    120
  );
  const padding = numberOption(options.padding, 2, 'padding', 0, 32);
  const ratio = info.viewBox.width / info.viewBox.height;
  const defaultW =
    options.height !== undefined
      ? Math.min(2048, Math.max(1, Math.round(options.height * ratio)))
      : Math.max(1, Math.round(Math.min(1, ratio) * 256));
  const width = numberOption(options.width, defaultW, 'width', 1, 2048);
  const defaultH = Math.min(2048, Math.max(1, Math.round(width / ratio)));
  const height = numberOption(options.height, defaultH, 'height', 1, 2048);
  const pivot = options.pivot ?? { x: 0.5, y: 0.5 };
  if (
    !pivot ||
    ![pivot.x, pivot.y].every(
      (coordinate) => Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1
    )
  )
    throw new SvgStoreError('pivot 需为 0 至 1 的 x、y。', 400, 'INVALID_ARGS');
  const declared = timeline?.segments ?? [];
  const ids = options.segmentIds;
  if (
    ids !== undefined &&
    (!Array.isArray(ids) ||
      !ids.length ||
      ids.length > 64 ||
      ids.some((id) => typeof id !== 'string') ||
      new Set(ids).size !== ids.length)
  )
    throw new SvgStoreError('segmentIds 须为不重复的片段 ID。', 400, 'INVALID_ARGS');
  const keyedDuration = Math.max(
    0,
    ...(timeline?.tracks ?? []).map(({ keys }) => keys.at(-1)?.atMs ?? 0)
  );
  const inferredDuration =
    !declared.length &&
    !timeline?.durationMs &&
    keyedDuration === 0 &&
    info.capabilities.hasAnimation
      ? await readSvgPlaybackDuration(svg, spec)
      : 0;
  const implicitId = active.activeAnimationId ?? 'default';
  const selected = declared.length
    ? ids
      ? ids.map((id) => declared.find((segment) => segment.id === id))
      : active.activeClip?.segmentId
        ? [declared.find((segment) => segment.id === timeline?.defaultSegmentId)]
        : declared
    : !ids || (ids.length === 1 && (ids[0] === implicitId || ids[0] === 'default'))
      ? [
          {
            id: ids?.[0] ?? implicitId,
            startMs: 0,
            endMs: timeline?.durationMs ?? Math.max(1000 / fps, inferredDuration, keyedDuration),
            loop: (active.loopMode ?? 'loop') === 'loop',
          },
        ]
      : [undefined];
  if (selected.some((entry) => !entry))
    throw new SvgStoreError('请求的精灵表片段不存在。', 404, 'SEGMENT_NOT_FOUND');
  const segments = selected.map((entry) => {
    const segment = entry!;
    return { ...segment, frames: spriteFrameTimes(segment.startMs, segment.endMs, fps) };
  });
  if (segments.reduce((sum, segment) => sum + segment.frames.length, 0) > MAX_FRAMES)
    throw new SvgStoreError('所选片段总帧数超限。请降低帧率或缩小片段范围。', 413, 'STORAGE_LIMIT');
  const release = await claimRecoveryMutex(
    path.join(root, '.maker', 'svg-sprite-export.lock'),
    () => new SvgStoreError('该项目正在交付精灵表。', 409, 'ARTBOARD_BUSY')
  );
  let staging: string | undefined;
  try {
    const { assetDir, target, parent, parentParts } = assetDirectory(root, options.targetDir);
    const prior = safeExisting(target, options.overwrite === true);
    let folder = root;
    for (const part of parentParts) {
      folder = path.join(folder, part);
      if (!stat(folder)) fs.mkdirSync(folder);
      if (!stat(folder)?.isDirectory()) unsafe();
    }
    const stageName = 'maker-sprite-stage-' + randomUUID();
    staging = path.join(parent, stageName);
    fs.mkdirSync(staging);
    const originalEntries = prior ? inventory(target, staging) : undefined;
    const files: string[] = [];
    let bytes = 0;
    const write = (relative: string, data: string | Buffer) => {
      const output = path.join(staging!, ...relative.split('/'));
      if (stat(output) && !stat(output)?.isFile()) unsafe();
      fs.writeFileSync(output, data);
      files.push(relative);
      bytes += typeof data === 'string' ? Buffer.byteLength(data) : data.length;
      if (bytes > MAX_BYTES) throw new SvgStoreError('图集输出体积超限。', 413, 'STORAGE_LIMIT');
    };
    const cellW = width + 2 * padding;
    const cellH = height + 2 * padding;
    const columns = Math.max(1, Math.floor(MAX_ATLAS / cellW));
    const pageSize = Math.min(64, columns * Math.floor(MAX_ATLAS / cellH));
    const aggregated = segments.length > 1;
    const childEntries: string[] = [];
    await withTransparentSvgFrames(
      svg,
      spec,
      width,
      height,
      async (render) => {
        for (const [segmentIndex, segment] of segments.entries()) {
          const prefix = aggregated ? 'clip-' + (segmentIndex + 1) + '-' + segment.id + '/' : '';
          if (prefix) fs.mkdirSync(path.join(staging!, prefix), { recursive: true });
          const pageCount = Math.ceil(segment.frames.length / pageSize);
          const frameKeys = segment.frames.map(
            (_, i) => 'clip' + segmentIndex + '_' + String(i).padStart(4, '0')
          );
          const remaining = Array.from(
            { length: pageCount - 1 },
            (_, i) => 'spritesheet-' + (i + 2) + '.json'
          );
          for (let page = 0; page < pageCount; page++) {
            const first = page * pageSize;
            const frames = segment.frames.slice(first, first + pageSize);
            const png = await render(frames.map(({ timeMs }) => timeMs));
            const packed = packTransparentSvgFrames(png, width, height, padding, columns);
            const stem = 'spritesheet' + (page ? '-' + (page + 1) : '');
            write(prefix + stem + '.png', packed.png);
            write(
              prefix + stem + '.json',
              JSON.stringify(
                {
                  frames: Object.fromEntries(
                    frames.map(({ duration }, i) => [
                      frameKeys[first + i],
                      {
                        frame: packed.positions[i],
                        rotated: false,
                        trimmed: false,
                        spriteSourceSize: { x: 0, y: 0, w: width, h: height },
                        sourceSize: { w: width, h: height },
                        duration,
                      },
                    ])
                  ),
                  ...(page === 0
                    ? {
                        animations: [
                          {
                            name: segment.id,
                            frames: frameKeys,
                            repeat: segment.loop ? 0 : 1,
                            fps,
                            pivot,
                          },
                        ],
                      }
                    : {}),
                  meta: {
                    image: stem + '.png',
                    size: { w: packed.width, h: packed.height },
                    ...(page === 0 && remaining.length ? { relatedMultiPacks: remaining } : {}),
                  },
                },
                null,
                2
              ) + '\n'
            );
          }
          childEntries.push(prefix + 'spritesheet.json');
        }
      },
      active.activeAnimationId
    );
    if (aggregated)
      write(
        'sprite.json',
        JSON.stringify({ meta: { relatedMultiPacks: childEntries } }, null, 2) + '\n'
      );
    let metaSummary: Record<string, unknown> | null = null;
    if (options.writeMeta !== false) {
      const stageDir = [...parentParts, stageName].join('/');
      await generateMeta(root, stageDir, assetDir, files, (summary) => {
        metaSummary = summary;
      });
    }
    const backup = prior ? path.join(parent, 'maker-sprite-backup-' + randomUUID()) : undefined;
    assetDirectory(root, options.targetDir);
    const stillExists = safeExisting(target, options.overwrite === true);
    if (
      stillExists !== prior ||
      (prior && JSON.stringify(inventory(target)) !== JSON.stringify(originalEntries))
    )
      throw new SvgStoreError('导出过程中目标目录已变化，请重新确认交付。', 409, 'TARGET_CHANGED');
    if (backup) fs.renameSync(target, backup);
    try {
      fs.renameSync(staging, target);
    } catch (error) {
      if (backup) {
        try {
          fs.renameSync(backup, target);
        } catch {
          throw new SvgStoreError(
            '发布失败，原图集仍保留在备份目录。',
            500,
            'SPRITE_EXPORT_RECOVERY_REQUIRED',
            { backupDir: path.relative(root, backup).split(path.sep).join('/') }
          );
        }
      }
      throw error;
    }
    staging = undefined;
    let retainedBackup: string | undefined;
    if (backup) {
      try {
        fs.rmSync(backup, { recursive: true, force: true });
      } catch {
        retainedBackup = path.relative(root, backup).split(path.sep).join('/');
      }
    }
    return {
      assetDir,
      entryJson: assetDir + '/' + (aggregated ? 'sprite.json' : childEntries[0]),
      files: files.map((file) => assetDir + '/' + file),
      metaSummary,
      ...(retainedBackup ? { retainedBackup } : {}),
    };
  } finally {
    try {
      if (staging) fs.rmSync(staging, { recursive: true, force: true });
    } finally {
      await release();
    }
  }
}

async function generateMeta(
  root: string,
  stageDir: string,
  assetDir: string,
  files: string[],
  receive: (value: Record<string, unknown>) => void
) {
  try {
    const rows: unknown[] = [];
    let generatorCommit: unknown;
    for (let i = 0; i < files.length; i += 100) {
      const result: Record<string, unknown> = await generateResourceMeta({
        target_dir: root,
        paths: files.slice(i, i + 100).map((file) => stageDir + '/' + file),
      });
      if (!result.success) throw new Error(String(result.error ?? 'UrhoX 生成器未完成。'));
      generatorCommit = result.generatorCommit;
      if (Array.isArray(result.results))
        rows.push(
          ...result.results.map((entry) => {
            if (!entry || typeof entry !== 'object') return entry;
            return Object.fromEntries(
              Object.entries(entry).map(([key, value]) => [
                key,
                typeof value === 'string' && value.startsWith(stageDir + '/')
                  ? assetDir + value.slice(stageDir.length)
                  : value,
              ])
            );
          })
        );
    }
    receive({ success: true, results: rows, generatorCommit });
  } catch (error) {
    throw new SvgStoreError(
      error instanceof Error ? error.message : String(error),
      400,
      'RESOURCE_META_FAILED'
    );
  }
}
