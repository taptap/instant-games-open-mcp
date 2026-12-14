import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { processPresence } from '../system/processPresence.js';
import { claimUiSaveLock } from '../uiEditor/saveLock.js';
import type { ImageJobArtifactRef, ImageJobRecord, ImageJobReceipt } from './imageContract.js';
import { SvgStoreError } from './model.js';

export const IMAGE_RESULT_LIMIT = 12 * 1024 * 1024;
const processId = randomUUID();
const activeJobs = new Set<string>();
const queues = new Map<string, Promise<unknown>>();
const extensions = ['png', 'jpg', 'webp', 'gif'] as const;
type ImageExtension = (typeof extensions)[number];
export type StoredImageJob = ImageJobRecord & { worker?: { pid: number; id: string } };

function stat(file: string) {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function atomicWrite(file: string, contents: Buffer | string) {
  const previous = stat(file);
  if (previous && !previous.isFile())
    throw new SvgStoreError('图片任务文件路径无效。', 400, 'UNSAFE_PATH');
  const temporary = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, contents);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
    if (process.platform !== 'win32') {
      const directory = fs.openSync(path.dirname(file), 'r');
      try {
        fs.fsyncSync(directory);
      } finally {
        fs.closeSync(directory);
      }
    }
  } finally {
    try {
      fs.unlinkSync(temporary);
    } catch {
      // Rename already removed the temporary file, or cleanup is unavailable.
    }
  }
}

function imageExtension(bytes: Buffer): ImageExtension {
  const header = bytes.toString('ascii', 0, 12);
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (header.startsWith('RIFF') && header.endsWith('WEBP')) return 'webp';
  if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) return 'gif';
  throw new SvgStoreError('渠道返回的图片格式无效。', 400, 'INVALID_IMAGE');
}

function stagedArtifact(stagedFile: string, bytes: Buffer): ImageJobArtifactRef {
  const ext = imageExtension(bytes);
  return {
    kind: 'staged-bytes',
    stagedFile,
    mimeType: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

export class ImageJobLedger {
  private readonly file: string;

  constructor(private readonly directory: string) {
    this.file = path.join(directory, 'image-jobs.json');
  }

  startTracking(job: StoredImageJob) {
    job.worker = { pid: process.pid, id: processId };
    activeJobs.add(job.jobId);
  }

  endTracking(job: ImageJobRecord) {
    activeJobs.delete(job.jobId);
  }

  private read(): StoredImageJob[] {
    const info = stat(this.file);
    if (!info) return [];
    if (!info.isFile()) throw new SvgStoreError('图片任务账本路径无效。', 400, 'UNSAFE_PATH');
    const jobs = JSON.parse(fs.readFileSync(this.file, 'utf8')) as StoredImageJob[];
    if (!Array.isArray(jobs)) throw new Error('图片任务账本格式无效。');
    return jobs;
  }

  list(): StoredImageJob[] {
    return this.read().map((job) => {
      if (
        (job.executionState !== 'queued' && job.executionState !== 'running') ||
        (job.worker?.pid === process.pid
          ? job.worker.id === processId && activeJobs.has(job.jobId)
          : job.worker && processPresence(job.worker.pid) !== 'missing')
      )
        return job;
      const artifact = this.findStaged(job.jobId);
      if (artifact) return { ...job, executionState: 'succeeded', artifact, recoverable: true };
      const queued = job.executionState === 'queued';
      return {
        ...job,
        executionState: queued ? 'stopped' : 'unknown',
        deliveryState: 'failed',
        errorCode: queued ? 'IMAGE_QUEUE_INTERRUPTED' : 'IMAGE_RESULT_UNKNOWN',
        error: queued
          ? '控制台已退出，排队任务未提交。'
          : '渠道结果未知。请核实原请求，避免重复扣费。',
      };
    });
  }

  /** Short disk transactions use the existing cross-process lock protocol. */
  async transaction<T>(
    action: (jobs: StoredImageJob[], save: () => void) => Promise<T> | T
  ): Promise<T> {
    const previous = queues.get(this.file) ?? Promise.resolve();
    const task = previous
      .catch(() => {})
      .then(async () => {
        const lockPath = this.file + '.lock';
        const busy = new SvgStoreError('图片任务账本正在写入。', 409, 'IMAGE_LEDGER_BUSY');
        for (let attempt = 0; ; attempt++) {
          let release: () => Promise<void>;
          try {
            release = await claimUiSaveLock(lockPath, () => busy);
          } catch (error) {
            if (error !== busy || attempt === 39) throw error;
            await delay(50);
            continue;
          }
          try {
            const jobs = this.list();
            return await action(jobs, () => atomicWrite(this.file, JSON.stringify(jobs)));
          } finally {
            await release();
          }
        }
      });
    queues.set(this.file, task);
    try {
      return await task;
    } finally {
      if (queues.get(this.file) === task) queues.delete(this.file);
    }
  }

  private stagingDirectory(create: boolean) {
    const directory = path.join(this.directory, 'image-staged');
    if (create && !stat(directory)) {
      try {
        fs.mkdirSync(directory, { mode: 0o700 });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    const info = stat(directory);
    if (!info) return;
    if (!info.isDirectory()) throw new SvgStoreError('图片暂存目录路径无效。', 400, 'UNSAFE_PATH');
    return directory;
  }

  stage(jobId: string, bytes: Buffer): ImageJobArtifactRef {
    if (bytes.length > IMAGE_RESULT_LIMIT)
      throw new SvgStoreError('渠道返回的图片超过 12 MiB。', 413, 'STORAGE_LIMIT');
    const stagedFile = jobId + '.' + imageExtension(bytes);
    const artifact = stagedArtifact(stagedFile, bytes);
    atomicWrite(path.join(this.stagingDirectory(true)!, stagedFile), bytes);
    return artifact;
  }

  /** Preserve in-memory provider results when the staging directory cannot be written. */
  spool(jobId: string, bytes: Buffer): ImageJobArtifactRef | undefined {
    if (bytes.length > IMAGE_RESULT_LIMIT) return;
    try {
      const file = '.image-result-' + jobId + '.' + imageExtension(bytes);
      const artifact = stagedArtifact(file, bytes);
      atomicWrite(path.join(this.directory, file), bytes);
      return artifact;
    } catch {
      // An invalid image or a failure of the entire canvas volume is unrecoverable here.
    }
  }

  readStaged(jobId: string, artifact: ImageJobArtifactRef): Buffer {
    const spooled = extensions.some(
      (ext) => artifact.stagedFile === '.image-result-' + jobId + '.' + ext
    );
    const directory = spooled ? this.directory : this.stagingDirectory(false);
    if (
      !directory ||
      (!spooled && !extensions.some((ext) => artifact.stagedFile === jobId + '.' + ext))
    )
      throw new SvgStoreError('图片暂存文件路径无效。', 400, 'UNSAFE_PATH');
    const bytes = readImageResultFile(path.join(directory, artifact.stagedFile!));
    if (stagedArtifact(artifact.stagedFile!, bytes).sha256 !== artifact.sha256)
      throw new SvgStoreError('图片暂存文件校验失败。', 409, 'IMAGE_ARTIFACT_CHANGED');
    return bytes;
  }

  clearSpool(artifact: ImageJobArtifactRef) {
    if (!/^\.image-result-[a-f0-9-]{36}\.(?:png|jpg|webp|gif)$/.test(artifact.stagedFile ?? ''))
      return;
    try {
      fs.unlinkSync(path.join(this.directory, artifact.stagedFile!));
    } catch {
      // The canonical artifact and ledger have already been committed.
    }
  }

  private findStaged(jobId: string): ImageJobArtifactRef | undefined {
    if (!/^[a-f0-9-]{36}$/.test(jobId)) return;
    try {
      const directory = this.stagingDirectory(false);
      for (const ext of extensions) {
        const name = jobId + '.' + ext;
        const file = directory && path.join(directory, name);
        if (file && stat(file)?.isFile()) return stagedArtifact(name, readImageResultFile(file));
      }
    } catch {
      // A missing or unreadable file does not establish that the provider succeeded.
    }
    try {
      for (const ext of extensions) {
        const name = '.image-result-' + jobId + '.' + ext;
        const file = path.join(this.directory, name);
        if (stat(file)?.isFile()) return stagedArtifact(name, readImageResultFile(file));
      }
    } catch {
      // Only intact artifacts establish upstream success.
    }
  }
}

export function readImageResultFile(file: string): Buffer {
  const info = stat(file);
  if (!info?.isFile()) throw new SvgStoreError('原图片文件不存在。', 404, 'NOT_FOUND');
  if (info.size > IMAGE_RESULT_LIMIT)
    throw new SvgStoreError('原图片超过 12 MiB。', 413, 'STORAGE_LIMIT');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const bytes = Buffer.alloc(info.size + 1);
    let size = 0;
    while (size < bytes.length) {
      const count = fs.readSync(fd, bytes, size, bytes.length - size, null);
      if (!count) break;
      size += count;
    }
    if (size !== info.size) throw new Error('读取时原图片文件已变化。');
    return bytes.subarray(0, size);
  } finally {
    fs.closeSync(fd);
  }
}

export function publicImageJob({
  worker: _worker,
  artifact,
  ...job
}: StoredImageJob): ImageJobRecord {
  // Remote result URLs may include signed query parameters, and paths are server-side.
  return {
    ...job,
    ...(artifact && {
      artifact: { kind: artifact.kind, mimeType: artifact.mimeType, sha256: artifact.sha256 },
    }),
  };
}

export function imageJobReceipt(job: ImageJobRecord, deduplicated = false): ImageJobReceipt {
  return {
    jobId: job.jobId,
    requestId: job.requestId,
    batchId: job.batchId,
    batchIndex: job.batchIndex,
    batchSize: job.batchSize,
    itemId: job.itemId,
    attemptId: job.attemptId,
    operation: job.operation,
    executionState: job.executionState,
    deliveryState: job.deliveryState,
    recoverable: job.recoverable,
    ...(deduplicated && { deduplicated: true }),
    remoteStatus: job.executionState,
  };
}
