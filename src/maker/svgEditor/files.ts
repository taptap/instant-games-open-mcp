import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
// @ts-expect-error pngjs does not ship declarations.
import pngjs from 'pngjs';
import { readImageBufferDimensions } from '../canvas/imageDimensions.js';
import { MAKER_DESIGN_TOKENS } from '../designSystem/index.js';
import {
  decodeVideoBase64,
  MAX_VIDEO_BYTES,
  validateVideoBytes,
  videoMimeForExt,
} from './videoMedia.js';
import type {
  SvgVideoDeliveryState,
  SvgVideoExecutionState,
  SvgVideoGenerationMeta,
  SvgVideoMode,
  SvgVideoProviderKind,
  SvgVideoReferenceSnapshot,
  SvgVideoSlotDraft,
} from './videoContract.js';
import type {
  ImageArtifactUploadResult,
  SvgImageDeliveryState,
  SvgImageExecutionState,
  SvgImageReferenceSnapshot,
} from './imageContract.js';
import {
  IMAGE_ARTIFACT_ID_PATTERN,
  SAFE_IMAGE_NAME_PATTERN,
  normalizeImageAdjustments,
  normalizeImageAssetHash,
  normalizeImageCrop,
  normalizeImageGeneration,
  normalizeImageSlotDraft,
} from './imageMedia.js';
export { summarizeActiveAgents } from './imageMedia.js';
import { GitCommandError, runGit } from '../git/exec.js';
import {
  composeAssemblySvg,
  mergeAssemblySpecs,
  validateAssemblyConfig,
  type ResolvedAssemblyPart,
} from './compose.js';
import { validateSvgAssetSpec, type SvgAssetSpec } from './controls.js';
import { normalizeSandboxSpec, resolveStageBoundNodeIds } from './sandbox.js';
import { auditSvgPlugin, type SvgPluginAudit } from './pluginAudit.js';
import {
  matchesBoardVersion,
  parseBoardVersion,
  parseBoardWriteback,
  patchBoardControlDefaults,
} from './boardWriteback.js';
import {
  MAX_SVG_CANVAS_BUNDLE_BYTES,
  MAX_SVG_CANVAS_PLUGIN_BYTES,
  validatePluginId,
  validatePluginRelPath,
  type SvgCanvasBundleV1,
  type SvgCanvasPluginManifest,
} from './pluginProtocol.js';
import {
  emptySvgCanvas,
  MAX_SVG_CANVAS_ITEMS,
  MAX_SVG_CANVAS_EDGES,
  MAX_SVG_CANVAS_NODES,
  normalizeCamera,
  sanitizeSvgTitle,
  SVG_ASSET_KINDS,
  normalizeSvgTags,
  SVG_ARROW_STYLES,
  SVG_EDGE_SIDES,
  SVG_CANVAS_JSON_LIMIT,
  SVG_CANVAS_SCHEMA,
  SvgStoreError,
  type ProjectSvgEntry,
  type SvgArtboardActivity,
  type SvgArtboardNode,
  type SvgArtboardRepairRequest,
  type SvgAssetKind,
  type SvgAssemblyConfig,
  type SvgCanvasCamera,
  type SvgCanvasDocument,
  type SvgCanvasEdge,
  type SvgEdgeSide,
  type SvgCanvasSelectionState,
  type SvgWorldRect,
  type SvgCanvasGroup,
  type SvgCanvasGuide,
  type SvgCanvasItem,
  type SvgImageItem,
  type SvgVideoItem,
  type SvgSandboxItem,
  type SvgCanvasSummary,
  type SvgCapabilities,
  type SvgLayerSummary,
  type SvgQaSummary,
  type SvgViewBox,
} from './model.js';
import {
  branchReviewLabel,
  isArtboardReviewApproved,
  normalizeStampReview,
  reconcileStampReview,
  requireOpenReview,
  requireSpecReview,
  REVIEW_ITEM_ID,
  reviewRevision,
  reviewText as activityText,
} from './reviews.js';
import {
  applySvgSpec,
  inspectSvgStructure,
  createBlankSvgContent,
  inspectSvgContent,
  MAX_SVG_BYTES,
  sanitizeAndScopeSvg,
  patchSvgLayerWithTarget,
  batchSetSvgPivots,
  batchSetBoardAnchors,
  inspectSvgGeometryAnchors,
  reparentSvgLayer,
  type SvgGeometryOptions,
  type SvgLayerPatch,
  type ParsedSvgInfo,
} from './svgInfo.js';
import type { ReparentLayerRequest, SetPivotsRequest } from './tracksContract.js';
import type { BakeSvgOptions, UrhoXSpriteExportOptions } from './tracksContract.js';
import { bakeSvgArtboard } from './baker.js';
import { exportUrhoXSpriteSheet } from './urhoxSpriteExport.js';
import { withTransparentSvgFrames } from './render.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_SCAN_DEPTH = 8;
const MAX_PROJECT_SVGS = 500;
const MIN_COORD = -100_000;
const MAX_COORD = 100_000;
const MIN_SIZE = 32;
const MAX_SIZE = 8192;
const canvasWriteQueues = new Map<string, Promise<unknown>>();
const MAX_CACHED_SVGS = 128;
const MAX_CACHED_DOCUMENTS = 8;
const MAX_CACHED_VERIFIED_SVGS = 64;
const MAX_CACHED_INLINE_SVGS = 64;
const CORRUPT_LOCK_MAX_AGE_MS = 5000;
const RECLAIM_LEASE_TTL_MS = 15_000;
const activeReclaimTokens = new Set<string>();
const svgInfoCache = new Map<
  string,
  {
    version?: fs.Stats;
    info: ReturnType<typeof inspectSvgStructure>;
  }
>();
const documentSnapshotCache = new Map<
  string,
  {
    version: fs.Stats;
    document: SvgCanvasDocument;
  }
>();
const verifiedSvgFileCache = new Map<
  string,
  {
    version: fs.Stats;
    contentHash: string;
    byteSize: number;
    content: Buffer;
  }
>();
const inlineSvgCache = new Map<string, { file: string; svg: string }>();

function lruSet<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): void {
  cache.delete(key);
  if (cache.size >= limit) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function invalidateFileCaches(file: string): void {
  svgInfoCache.delete(file);
  documentSnapshotCache.delete(file);
  verifiedSvgFileCache.delete(file);
  for (const [key, entry] of inlineSvgCache.entries()) {
    if (entry.file === file) inlineSvgCache.delete(key);
  }
}

interface SnapshotDiffOptions {
  compareNodeId?: string;
  timesMs?: unknown;
  crop?: unknown;
  width?: number;
  outputPath?: string;
  pushAsImageCard?: boolean;
}

interface SnapshotRaster {
  width: number;
  height: number;
  data: Buffer;
}

const snapshotPng = pngjs.PNG as {
  sync: { read(png: Buffer): SnapshotRaster; write(raster: SnapshotRaster): Buffer };
};

interface CanvasRevisionOptions {
  expectedRevision?: number;
}

interface CanvasTransactionEntry {
  subdir: 'svgs' | 'undo' | 'images';
  fileName: string;
  backupName?: string;
  existed: boolean;
}

interface CanvasTransaction {
  canvasId: string;
  targetRevision: number;
  documentHash?: string;
  entries: CanvasTransactionEntry[];
}

function invalidTransaction(): never {
  throw new SvgStoreError('画布事务日志损坏或包含不安全的路径。', 500, 'INVALID_TRANSACTION');
}

type SvgPreflight = (content: string, info: ParsedSvgInfo) => void | Promise<void>;
type ArtboardWriteReceipt = {
  document: SvgCanvasDocument;
  node: SvgArtboardNode;
  mergedFromRevision?: number;
};

class CanvasSnapshotMismatch extends SvgStoreError {
  constructor() {
    super('SVG 文件与画布记录不一致。', 409, 'SVG_CONTENT_MISMATCH');
  }
}

interface UpdateArtboardOptions extends CanvasRevisionOptions {
  assetKind?: SvgAssetKind;
  tags?: unknown;
  content?: string;
  baseFrozenHash?: string | null;
  freezeBase?: boolean;
  allowFrozenBaseOverwrite?: boolean;
  coverTimeMs?: number | null;
  generation?: 'complete' | 'cancel';
  reviewId?: string;
  summary?: string;
  repair?: SvgArtboardRepairRequest;
  title?: string;
  spec?: unknown;
  companionSpec?: boolean;
  locked?: boolean;
  force?: boolean;
  preflight?: SvgPreflight;
  repairRequiredDetails?: (node: SvgArtboardNode) => Record<string, unknown>;
}

interface ImagePlacement extends CanvasRevisionOptions {
  title?: string;
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  linkFrom?: ArtboardLinkFrom;
  generation?: unknown;
  prompt?: string;
  negativePrompt?: string;
  provider?: string;
  model?: string;
  aspectRatio?: string;
  operation?: string;
  sourceItemId?: string;
  agentId?: string;
  maskBbox?: unknown;
  jobId?: string;
  requestId?: string;
  batchId?: string;
  batchIndex?: number;
  batchSize?: number;
  refs?: SvgImageReferenceSnapshot[];
  referenceItemIds?: string[];
  regionMask?: unknown;
  outpaint?: unknown;
  slotDraft?: unknown;
  quality?: string;
  targetSize?: string;
  transparent?: boolean;
  providerFingerprint?: string;
  linkRefs?: boolean;
  executionState?: SvgImageExecutionState;
  deliveryState?: SvgImageDeliveryState;
  recoverable?: boolean;
}

interface ImageAttempt extends CanvasRevisionOptions {
  attemptId?: string;
  allowLocked?: boolean;
}

interface ImageSettlement extends ImageAttempt {
  executionState?: SvgImageExecutionState;
  deliveryState?: SvgImageDeliveryState;
  recoverable?: boolean;
  stopWaiting?: boolean;
}

type ImagePushOptions = ImagePlacement &
  ImageAttempt & {
    itemId?: string;
    dataBase64?: string;
    mimeType?: string;
    filePath?: string;
    recoverStopped?: boolean;
  };

function checkTimelineReviewSubmission(options: UpdateArtboardOptions): void {
  if (options.expectedRevision === undefined) {
    throw new SvgStoreError(
      '提交时间轴待办需要当前画布 expectedRevision，请先读取画板。',
      400,
      'EXPECTED_REVISION_REQUIRED'
    );
  }
  const allowed = new Set([
    'spec',
    'reviewId',
    'summary',
    'expectedRevision',
    'preflight',
    'repairRequiredDetails',
  ]);
  const unexpected = Object.entries(options)
    .filter(
      ([key, value]) =>
        value !== undefined &&
        !allowed.has(key) &&
        !(value === false && (key === 'force' || key === 'companionSpec'))
    )
    .map(([key]) => key);
  if (unexpected.length) {
    throw new SvgStoreError(
      '提交时间轴待办时请单独保存 Spec，其他画板属性需分开更新。',
      400,
      'TIMELINE_REVIEW_SPEC_ONLY',
      { fields: unexpected }
    );
  }
}

type MicroEditOptions = CanvasRevisionOptions & {
  baseContentHash?: string;
  expectedMutationRevision?: number;
  locked?: false;
  force?: boolean;
};
interface MicroEditUndo {
  nodeId: string;
  revision: number;
  beforeHash: string;
  afterHash: string;
  beforeSpec?: SvgAssetSpec;
  afterSpecHash: string;
}

function microEditHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function assertBaseWrite(
  node: SvgArtboardNode,
  options: UpdateArtboardOptions,
  microEdit = false
): boolean {
  const contentChanged =
    options.content !== undefined && microEditHash(options.content) !== node.contentHash;
  if (!contentChanged || microEdit) return contentChanged;
  if (node.baseFrozenHash && options.allowFrozenBaseOverwrite !== true) {
    throw new SvgStoreError('底稿已冻结，无法整板替换 SVG。', 409, 'BASE_FROZEN', {
      code: 'BASE_FROZEN',
      baseFrozenHash: node.baseFrozenHash,
      contentHash: node.contentHash,
      recommendedActions: [
        'inspect(include_geometry=true)',
        'patch_layer',
        'set_pivots',
        'reparent_layer',
        'push(spec only without content)',
        'reserve(branch from node)',
      ],
      hint: '动效迭代用 push(spec only) 更新 spec.timeline.tracks；局部修图用 patch_layer / set_pivots / reparent_layer。需要整板重画时，新建关联的对照稿，或经用户确认后显式传 allowFrozenBaseOverwrite: true（MCP allow_frozen_base_overwrite）。',
    });
  }
  if (
    options.repairRequiredDetails &&
    !options.generation &&
    options.repair?.phase !== 'complete'
  ) {
    throw new SvgStoreError(
      '替换 SVG 内容前请先开始返修，再使用原画板的任务回执提交。',
      409,
      'REPAIR_BEGIN_REQUIRED',
      { base_content_hash: node.contentHash, ...options.repairRequiredDetails(node) }
    );
  }
  return contentChanged;
}

function hasFrozenBaseDrift(node: SvgArtboardNode): boolean {
  return Boolean(node.baseFrozenHash && node.baseFrozenHash !== node.contentHash);
}

function transactionTargetName(subdir: string, fileName: unknown): fileName is string {
  if (subdir === 'images')
    return typeof fileName === 'string' && SAFE_IMAGE_NAME_PATTERN.test(fileName);
  return (
    typeof fileName === 'string' &&
    fileName.length === (fileName.endsWith('.json') ? 41 : 40) &&
    (fileName.endsWith('.svg') || (subdir === 'undo' && fileName.endsWith('.json'))) &&
    fileName === fileName.toLowerCase() &&
    UUID_PATTERN.test(fileName.slice(0, fileName.lastIndexOf('.')))
  );
}

function optionalLocked(value: unknown): { locked?: boolean } {
  if (value === undefined) return {};
  if (typeof value !== 'boolean') {
    throw new SvgStoreError('locked 必须是布尔值。', 400, 'INVALID_DOCUMENT');
  }
  return { locked: value };
}

function isProcessGone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

interface LockSnapshot {
  pid?: number;
  token?: string;
  stat: fs.Stats;
  contentHash: string;
}

function sameFileVersion(a: fs.Stats, b: fs.Stats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs
  );
}

function readLockSnapshot(filename: string, allowLegacyPid = false): LockSnapshot | undefined {
  const stat = storedStat(filename);
  if (!stat?.isFile()) return undefined;
  let fd: number;
  try {
    fd = fs.openSync(filename, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  let raw = '';
  const digest = createHash('sha256');
  try {
    if (!sameFileVersion(stat, fs.fstatSync(fd))) return undefined;
    if (stat.size <= 1024) {
      const bytes = fs.readFileSync(fd);
      digest.update(bytes);
      raw = bytes.toString('utf8');
    } else {
      const chunk = Buffer.alloc(64 * 1024);
      for (let offset = 0; offset < stat.size; ) {
        const size = fs.readSync(fd, chunk, 0, Math.min(chunk.length, stat.size - offset), offset);
        if (size === 0) return undefined;
        digest.update(chunk.subarray(0, size));
        offset += size;
      }
    }
    if (!sameFileVersion(stat, fs.fstatSync(fd))) return undefined;
  } finally {
    fs.closeSync(fd);
  }
  let owner: Record<string, unknown> | undefined;
  try {
    owner = asRecord(JSON.parse(raw));
  } catch {
    // A writer can be between exclusive creation and publishing its identity.
  }
  const pid = owner?.pid ?? (allowLegacyPid && /^\d+$/.test(raw.trim()) ? Number(raw) : undefined);
  return {
    stat,
    contentHash: digest.digest('hex'),
    ...(typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0 ? { pid } : {}),
    ...(typeof owner?.token === 'string' ? { token: owner.token } : {}),
  };
}

function removeLockVersion(filename: string, snapshot: LockSnapshot, deadline?: number): boolean {
  const stat = storedStat(filename);
  if (!stat?.isFile() || !sameFileVersion(stat, snapshot.stat)) return false;
  if (deadline !== undefined && Date.now() >= deadline) return false;
  try {
    fs.unlinkSync(filename);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

function isOldLock(snapshot: LockSnapshot): boolean {
  return Date.now() - snapshot.stat.mtimeMs > CORRUPT_LOCK_MAX_AGE_MS;
}

function isStaleLock(snapshot: LockSnapshot): boolean {
  return snapshot.pid === undefined ? isOldLock(snapshot) : isProcessGone(snapshot.pid);
}

function lockTargetKey(snapshot: LockSnapshot): string {
  const { pid, token, stat, contentHash } = snapshot;
  const identity =
    pid && token ? token : [stat.dev, stat.ino, stat.size, stat.mtimeMs, contentHash].join(':');
  return createHash('sha256').update(identity).digest('hex');
}

function releaseOwnedLock(filename: string, ownerToken: string): void {
  try {
    const snapshot = readLockSnapshot(filename);
    if (snapshot?.pid === process.pid && snapshot.token === ownerToken) {
      removeLockVersion(filename, snapshot);
    }
  } catch {
    // Another owner or a transient filesystem error can prevent cleanup.
  }
}

function writeLockOwner(fd: number, token: string): void {
  fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, createdAt: Date.now() }));
}

function createOwnedLock(filename: string, token: string): boolean {
  if (storedStat(filename)) return false;
  // Publish the main lock as a complete record, even if the writer pauses at file creation.
  const prepared = `${filename}.owner.${process.pid}.${token}`;
  const fd = fs.openSync(prepared, 'wx', 0o600);
  try {
    try {
      writeLockOwner(fd, token);
    } finally {
      fs.closeSync(fd);
    }
    fs.linkSync(prepared, filename);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    return false;
  } finally {
    try {
      fs.rmSync(prepared, { force: true });
    } catch {
      // A housekeeping failure must not hide a successful acquisition.
    }
  }
}

interface ReclaimGeneration {
  file: string;
  generation: number;
  targetKey: string;
  markers: Map<string, string>;
}

function reclaimGenerations(filename: string): ReclaimGeneration[] {
  const folder = path.dirname(filename);
  const prefix = path.basename(filename) + '.reclaim.';
  const generations = new Map<string, ReclaimGeneration>();
  for (const name of fs.readdirSync(folder)) {
    if (!name.startsWith(prefix)) continue;
    const match = /^([0-9a-f]{64})\.(0|[1-9]\d*)(?:\.abandoned\.([0-9a-f]{64}))?$/.exec(
      name.slice(prefix.length)
    );
    if (!match || !Number.isSafeInteger(Number(match[2]))) continue;
    const file = path.join(folder, prefix + match[1] + '.' + match[2]);
    const entry = generations.get(file) ?? {
      file,
      generation: Number(match[2]),
      targetKey: match[1],
      markers: new Map<string, string>(),
    };
    if (match[3]) entry.markers.set(match[3], path.join(folder, name));
    generations.set(file, entry);
  }
  return [...generations.values()].sort((a, b) => a.generation - b.generation);
}

type LockVersion = { file: string; snapshot: LockSnapshot };

function reclaimMarkerKey(stat: fs.Stats, token?: string): string {
  const identity = token ?? [stat.dev, stat.ino, stat.birthtimeMs].join(':');
  return createHash('sha256').update(identity).digest('hex');
}

function retiredReclaimFiles(entry: ReclaimGeneration): LockVersion[] | undefined {
  const snapshot = readLockSnapshot(entry.file);
  const retired: LockVersion[] = [];
  for (const file of entry.markers.values()) {
    const marker = readLockSnapshot(file);
    if (marker) retired.push({ file, snapshot: marker });
  }
  if (!snapshot) return retired.length > 0 && !storedStat(entry.file) ? retired : undefined;
  if (snapshot.pid === process.pid) {
    if (snapshot.token !== undefined && activeReclaimTokens.has(snapshot.token)) return undefined;
  } else {
    const marker = entry.markers.get(reclaimMarkerKey(snapshot.stat, snapshot.token));
    const expired = Date.now() - snapshot.stat.mtimeMs >= RECLAIM_LEASE_TTL_MS;
    if (!retired.some(({ file }) => file === marker) && !expired && !isStaleLock(snapshot)) {
      return undefined;
    }
  }
  retired.push({ file: entry.file, snapshot });
  return retired;
}

function cleanupAbandonedReclaim(filename: string, targetKey: string, marker: string): boolean {
  try {
    const current = readLockSnapshot(filename, true);
    if (current ? lockTargetKey(current) === targetKey : storedStat(filename)) return false;
    const snapshot = readLockSnapshot(marker);
    if (snapshot) cleanupLockVersion(marker, snapshot);
    return true;
  } catch {
    // Keep the marker when the target's retirement cannot be confirmed.
    return false;
  }
}

function withReclaimGeneration(
  filename: string,
  targetKey: string,
  operation: (previous: LockVersion[], deadline: number) => boolean
): boolean {
  const entries = () =>
    reclaimGenerations(filename).filter((entry) => entry.targetKey === targetKey);
  const existing = entries();
  const highest = existing[existing.length - 1];
  if (highest && !retiredReclaimFiles(highest)) return false;
  const generation = (highest?.generation ?? -1) + 1;
  if (!Number.isSafeInteger(generation)) return false;
  const file = `${filename}.reclaim.${targetKey}.${generation}`;
  const token = randomUUID();
  // Budget from before exclusive creation, including time the record may remain unpublished.
  const deadline = Date.now() + Math.min(CORRUPT_LOCK_MAX_AGE_MS, RECLAIM_LEASE_TTL_MS / 2);
  let fd: number;
  try {
    fd = fs.openSync(file, 'wx', 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    return false;
  }
  activeReclaimTokens.add(token);
  let published = false;
  let targetRetired = false;
  try {
    if (Date.now() >= deadline) return false;
    writeLockOwner(fd, token);
    published = true;
    const current = entries();
    if (current.pop()?.generation !== generation || readLockSnapshot(file)?.token !== token) {
      return false;
    }
    const previous: LockVersion[] = [];
    for (const prior of current) {
      // A paused predecessor may have published its PID since we opened this generation.
      const retired = retiredReclaimFiles(prior);
      if (!retired) return false;
      previous.push(...retired);
    }
    targetRetired = operation(previous, deadline);
    return targetRetired;
  } finally {
    let marker: string | undefined;
    try {
      if (!targetRetired) {
        // Keep the claimed name reserved. The marker also preserves its generation if the
        // record is removed externally, and only authorizes retiring this specific owner.
        const key = reclaimMarkerKey(fs.fstatSync(fd), published ? token : undefined);
        marker = file + '.abandoned.' + key;
        fs.writeFileSync(marker, '', { flag: 'wx', mode: 0o600 });
      }
    } finally {
      activeReclaimTokens.delete(token);
      fs.closeSync(fd);
      if (targetRetired || (marker && cleanupAbandonedReclaim(filename, targetKey, marker))) {
        releaseOwnedLock(file, token);
      }
      if (targetRetired) {
        try {
          // A delayed predecessor can publish its marker during the removal of the main lock.
          for (const entry of entries()) {
            for (const file of entry.markers.values()) {
              const snapshot = readLockSnapshot(file);
              if (snapshot) cleanupLockVersion(file, snapshot);
            }
          }
        } catch {
          // The next owner can retry housekeeping.
        }
      }
    }
  }
}

function cleanupLockVersion(filename: string, snapshot: LockSnapshot): void {
  try {
    removeLockVersion(filename, snapshot);
  } catch {
    // The next owner can retry housekeeping.
  }
}

function tryReclaimStaleLock(filename: string): boolean {
  const target = readLockSnapshot(filename, true);
  if (!target || !isStaleLock(target)) return false;
  const targetKey = lockTargetKey(target);
  return withReclaimGeneration(filename, targetKey, (previous, deadline) => {
    const current = readLockSnapshot(filename, true);
    if (current && lockTargetKey(current) === targetKey) {
      if (!isStaleLock(current) || !removeLockVersion(filename, current, deadline)) return false;
    } else if (storedStat(filename) && !current) {
      return false;
    }
    for (const { file, snapshot } of previous) cleanupLockVersion(file, snapshot);
    return true;
  });
}

function cleanupReclaimHistory(filename: string, token: string): void {
  const currentKey = createHash('sha256').update(token).digest('hex');
  const highest = new Map(reclaimGenerations(filename).map((entry) => [entry.targetKey, entry]));
  for (const [targetKey, latest] of highest) {
    if (targetKey === currentKey) continue;
    const retired = retiredReclaimFiles(latest);
    if (!retired?.every(({ snapshot }) => isOldLock(snapshot))) continue;
    withReclaimGeneration(filename, targetKey, (previous) => {
      for (const prior of previous) cleanupLockVersion(prior.file, prior.snapshot);
      return true;
    });
  }
  const folder = path.dirname(filename);
  const prefix = path.basename(filename) + '.owner.';
  for (const name of fs.readdirSync(folder)) {
    if (!name.startsWith(prefix)) continue;
    const match = /^(\d+)\.([0-9a-f-]{36})$/.exec(name.slice(prefix.length));
    const pid = match ? Number(match[1]) : 0;
    if (!Number.isSafeInteger(pid) || pid < 1 || !isProcessGone(pid)) continue;
    const file = path.join(folder, name);
    const snapshot = readLockSnapshot(file);
    if (snapshot) cleanupLockVersion(file, snapshot);
  }
}

function hasLockedNodeMutation(prior: SvgArtboardNode, next: SvgArtboardNode): boolean {
  return (
    prior.x !== next.x ||
    prior.y !== next.y ||
    prior.width !== next.width ||
    prior.height !== next.height ||
    prior.title !== next.title ||
    (prior.coverTimeMs ?? null) !== (next.coverTimeMs ?? null) ||
    prior.groupId !== next.groupId ||
    prior.sourceAssetPath !== next.sourceAssetPath ||
    prior.deliveredAssetPath !== next.deliveredAssetPath ||
    JSON.stringify(prior.assembly ?? null) !== JSON.stringify(next.assembly ?? null) ||
    JSON.stringify(prior.spec ?? null) !== JSON.stringify(next.spec ?? null)
  );
}

function hasLockedItemMutation(prior: SvgCanvasItem, next: SvgCanvasItem): boolean {
  const { locked: _a, ...priorRest } = prior;
  const { locked: _b, ...nextRest } = next;
  return !isDeepStrictEqual(priorRest, nextRest);
}

function assertNoAssemblyCycle(
  nodes: SvgArtboardNode[],
  targetNodeId: string,
  nextAssembly: SvgAssemblyConfig
): void {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const visiting = new Set<string>();
  const stack = nextAssembly.parts.map((part) => part.sourceNodeId);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (id === targetNodeId) {
      throw new SvgStoreError('组合装配存在循环引用。', 400, 'ASSEMBLY_CYCLE', {
        nodeId: targetNodeId,
      });
    }
    if (visiting.has(id)) continue;
    visiting.add(id);
    const dep = byId.get(id);
    if (dep?.assembly) {
      for (const part of dep.assembly.parts) {
        stack.push(part.sourceNodeId);
      }
    }
  }
}

function assertEditable(
  node: SvgArtboardNode,
  options: { locked?: boolean; force?: boolean }
): void {
  if (node.locked === true && options.force !== true && options.locked !== false) {
    throw new SvgStoreError('画板已锁定，请先解锁或传入 --force。', 409, 'ARTBOARD_LOCKED', {
      nodeId: node.id,
    });
  }
}

function assertGenerationPending(
  node: SvgArtboardNode,
  generation: UpdateArtboardOptions['generation']
) {
  if (generation && !node.generationPending) {
    throw new SvgStoreError('画板已不处于生成中，请重新检查画板。', 409, 'GENERATION_NOT_PENDING', {
      nodeId: node.id,
    });
  }
}

function assertRepairTarget(node: SvgArtboardNode, repair?: SvgArtboardRepairRequest) {
  if (!repair) return;
  if (repair.phase === 'begin') {
    if (node.contentHash !== repair.baseContentHash) {
      throw new SvgStoreError(
        '画板内容已更新，请重新读取后再开始返修。',
        409,
        'ARTBOARD_CONTENT_CHANGED'
      );
    }
    if (node.generationPending || node.repairTask) {
      throw new SvgStoreError('画板已有进行中的任务。', 409, 'ARTBOARD_BUSY');
    }
    if (node.assembly) {
      throw new SvgStoreError('组合装配请修改源部件。', 409, 'ASSEMBLY_EDIT_REQUIRED');
    }
  } else if (
    node.workStatus !== 'repairing' ||
    !node.repairTask ||
    node.repairTask.id !== repair.taskId ||
    node.contentHash !== node.repairTask.baseContentHash
  ) {
    throw new SvgStoreError(
      '返修任务已结束、已失效或与当前任务不符。',
      409,
      'REPAIR_TASK_MISMATCH'
    );
  } else if (
    repair.phase === 'complete' &&
    (node.repairTask.requiresBaseConfirmation || repair.baseContentHash !== undefined) &&
    repair.baseContentHash !== node.contentHash
  ) {
    throw new SvgStoreError(
      '返修期间图层已更新，请重读 SVG 并在新内容上合并返修后再提交。',
      409,
      'ARTBOARD_CONTENT_CHANGED',
      { base_content_hash: node.contentHash }
    );
  }
}

function readArtboardActivity(value: unknown, revision: number): SvgArtboardActivity | undefined {
  const activity = asRecord(value);
  if (!activity) return undefined;
  const { kind, status, at, revision: atRevision } = activity;
  const label = activityText(activity.label, 512);
  const detail = activityText(activity.detail, 512);
  if (
    (kind !== 'generate' &&
      kind !== 'repair' &&
      kind !== 'patch_layer' &&
      kind !== 'update_spec' &&
      kind !== 'compose' &&
      kind !== 'deliver' &&
      kind !== 'import') ||
    (status !== 'done' && status !== 'failed' && status !== 'cancelled') ||
    typeof at !== 'string' ||
    !Number.isFinite(Date.parse(at)) ||
    new Date(at).toISOString() !== at ||
    typeof atRevision !== 'number' ||
    !Number.isSafeInteger(atRevision) ||
    atRevision < 1 ||
    atRevision > revision ||
    !label
  )
    return undefined;
  return { kind, status, label, at, revision: atRevision, ...(detail ? { detail } : {}) };
}

type ArtboardActivity = Omit<SvgArtboardActivity, 'at' | 'revision'>;

function stampArtboardActivity(
  node: SvgArtboardNode,
  document: SvgCanvasDocument,
  activity: ArtboardActivity
) {
  node.lastActivity = readArtboardActivity(
    { ...activity, at: document.updatedAt, revision: document.revision },
    document.revision
  );
}

function updateActivity(
  options: UpdateArtboardOptions,
  repairSummary?: string
): ArtboardActivity | undefined {
  if (options.generation === 'complete')
    return { kind: 'generate', label: '已生成成稿', status: 'done' };
  if (options.generation === 'cancel')
    return { kind: 'generate', label: '已取消生成', status: 'cancelled' };
  const suffix = repairSummary ? ' · ' + repairSummary : '';
  if (options.repair?.phase === 'complete')
    return { kind: 'repair', label: '返修完成' + suffix, status: 'done' };
  if (options.repair?.phase === 'fail')
    return { kind: 'repair', label: '返修未完成' + suffix, status: 'failed' };
  if (options.repair?.phase === 'cancel')
    return { kind: 'repair', label: '已取消返修', status: 'cancelled' };
  if (options.content === undefined && options.spec !== undefined)
    return { kind: 'update_spec', label: '已更新验收参数', status: 'done' };
  return undefined;
}

function artboardWorkFields(
  raw: Record<string, unknown>,
  contentHash: string
): Pick<SvgArtboardNode, 'workStatus' | 'repairTask'> {
  const task = asRecord(raw.repairTask);
  if (
    raw.workStatus === 'repairing' &&
    typeof task?.id === 'string' &&
    UUID_PATTERN.test(task.id) &&
    task.baseContentHash === contentHash
  ) {
    const summary = activityText(task.summary, 80);
    const reviewId = storedReviewId(task.reviewId);
    const reviewRound = reviewRevision(task.reviewRound);
    return {
      workStatus: 'repairing' as const,
      repairTask: {
        id: task.id,
        baseContentHash: contentHash,
        ...(task.requiresBaseConfirmation === true ? { requiresBaseConfirmation: true } : {}),
        ...(summary ? { summary } : {}),
        ...(reviewId ? { reviewId, ...(reviewRound ? { reviewRound } : {}) } : {}),
        ...(task.previousStatus === 'review' || task.previousStatus === 'failed'
          ? { previousStatus: task.previousStatus }
          : {}),
      },
    };
  }
  return raw.workStatus === 'review' || raw.workStatus === 'failed'
    ? { workStatus: raw.workStatus }
    : {};
}

function storedReviewId(value: unknown): string | undefined {
  return typeof value === 'string' && REVIEW_ITEM_ID.test(value) ? value : undefined;
}

function artboardReservationFields(
  raw:
    | Pick<SvgArtboardNode, 'generationPending' | 'pendingReviewId' | 'pendingReviewRound'>
    | Record<string, unknown>
): Pick<SvgArtboardNode, 'generationPending' | 'pendingReviewId' | 'pendingReviewRound'> {
  if (raw.generationPending !== true) return {};
  const pendingReviewId = storedReviewId(raw.pendingReviewId);
  const pendingReviewRound = reviewRevision(raw.pendingReviewRound);
  return {
    generationPending: true,
    ...(pendingReviewId
      ? { pendingReviewId, ...(pendingReviewRound ? { pendingReviewRound } : {}) }
      : {}),
  };
}

function edgeSide(value: unknown) {
  if (value === undefined) return undefined;
  const side = SVG_EDGE_SIDES.find((entry) => entry === value);
  if (!side)
    throw new SvgStoreError('连线方向必须为 left、right、top 或 bottom。', 400, 'INVALID_EDGE');
  return side;
}

function normalizeEdges(
  raw: unknown,
  nodes: SvgArtboardNode[],
  items: SvgCanvasItem[],
  groups: SvgCanvasGroup[]
): SvgCanvasEdge[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new SvgStoreError('edges 必须是数组。', 400, 'INVALID_EDGE');
  if (raw.length > MAX_SVG_CANVAS_EDGES) {
    throw new SvgStoreError(
      '单张画布最多包含 ' + MAX_SVG_CANVAS_EDGES + ' 条连线。',
      413,
      'STORAGE_LIMIT'
    );
  }
  const endpoints = new Set([...nodes, ...items, ...groups].map(({ id }) => id));
  const pairs = new Set<string>();
  const ids = new Set<string>();
  const edges: SvgCanvasEdge[] = [];
  for (const value of raw) {
    const edge = asRecord(value);
    const { id, fromId: rawFromId, toId: rawToId, label, kind, order } = edge ?? {};
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      id.length > 128 ||
      typeof rawFromId !== 'string' ||
      !rawFromId ||
      typeof rawToId !== 'string' ||
      !rawToId
    ) {
      throw new SvgStoreError('连线 ID 或端点无效。', 400, 'INVALID_EDGE');
    }
    const fromId = canonicalEndpoint(rawFromId, endpoints);
    const toId = canonicalEndpoint(rawToId, endpoints);
    if (fromId === toId)
      throw new SvgStoreError('连线的两个端点必须不同。', 400, 'SELF_EDGE_FORBIDDEN', {
        fromId,
        toId,
      });
    const fromSide = edgeSide(edge?.fromSide);
    const toSide = edgeSide(edge?.toSide);
    if (label !== undefined && typeof label !== 'string') {
      throw new SvgStoreError('连线标签必须是文本。', 400, 'INVALID_EDGE');
    }
    if (kind !== undefined && kind !== 'reference' && kind !== 'derived' && kind !== 'flow')
      throw new SvgStoreError('连线类型无效。', 400, 'INVALID_EDGE');
    if (
      order !== undefined &&
      (typeof order !== 'number' ||
        !Number.isInteger(order) ||
        order < 0 ||
        order >= MAX_SVG_CANVAS_ITEMS)
    )
      throw new SvgStoreError('连线顺序无效。', 400, 'INVALID_EDGE');
    const trimmedLabel = label?.trim().slice(0, 80);
    const pair = JSON.stringify([fromId, toId, kind === 'reference']);
    if (!endpoints.has(fromId) || !endpoints.has(toId) || pairs.has(pair)) continue;
    if (ids.has(id)) throw new SvgStoreError('连线 ID 重复。', 400, 'INVALID_EDGE', { edgeId: id });
    ids.add(id);
    pairs.add(pair);
    edges.push({
      id,
      fromId,
      toId,
      ...(fromSide ? { fromSide } : {}),
      ...(toSide ? { toSide } : {}),
      ...(trimmedLabel ? { label: trimmedLabel } : {}),
      ...(kind ? { kind } : {}),
      ...(order !== undefined ? { order } : {}),
    });
  }
  return edges;
}

function canonicalEndpoint(id: string, endpoints: ReadonlySet<string>): string {
  return !endpoints.has(id) && UUID_PATTERN.test(id) ? id.toLowerCase() : id;
}

function normalizeZOrder(
  raw: unknown,
  nodes: readonly SvgArtboardNode[],
  items: readonly SvgCanvasItem[]
): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = new Set<string>([
    ...nodes.map((node) => node.id),
    ...items.filter((item) => item.type !== 'frame').map((item) => item.id),
  ]);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const id = valid.has(entry) ? entry : entry.toLowerCase();
    if (!valid.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.length > 0 ? out : undefined;
}

function selectionState(
  document: SvgCanvasDocument,
  raw: unknown,
  updatedAt: string
): SvgCanvasSelectionState {
  const input = asRecord(raw) ?? {};
  const items = document.items ?? [];
  const selected = (value: unknown, ids: string[], normalize = false) => {
    const allowed = new Set(ids);
    if (!Array.isArray(value)) return [];
    const found = new Set<string>();
    for (const entry of value) {
      if (typeof entry !== 'string') continue;
      const id = normalize ? canonicalEndpoint(entry, allowed) : entry;
      if (allowed.has(id)) found.add(id);
    }
    return [...found];
  };
  const rawViewport = asRecord(input.viewport);
  const { x, y, width, height } = rawViewport ?? {};
  const viewport =
    [x, y, width, height].every((v) => typeof v === 'number' && Number.isFinite(v)) &&
    Number(width) > 0 &&
    Number(height) > 0
      ? ({ x, y, width, height } as SvgWorldRect)
      : undefined;
  const layerId =
    typeof input.selectedLayerId === 'string' && input.selectedLayerId.trim()
      ? input.selectedLayerId.trim().slice(0, 256)
      : null;
  const frameId =
    items.find((item) => item.type === 'frame' && item.id === input.selectedFrameId)?.id ?? null;
  const selectedNodeIds = selected(
    input.selectedNodeIds,
    document.nodes.map(({ id }) => id),
    true
  );
  return {
    canvasId: document.id,
    updatedAt,
    selectedNodeIds,
    selectedItemIds: selected(
      input.selectedItemIds,
      items.map(({ id }) => id)
    ),
    ...(input.selectedLayerId !== undefined
      ? { selectedLayerId: selectedNodeIds.length ? layerId : null }
      : {}),
    ...(input.selectedFrameId !== undefined ? { selectedFrameId: frameId } : {}),
    ...(viewport ? { viewport } : {}),
  };
}

interface ArtboardLinkFrom {
  fromId: string;
  fromSide?: SvgEdgeSide;
  toSide?: SvgEdgeSide;
  label?: string;
}

interface ArtboardPlacement extends CanvasRevisionOptions {
  agentId?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  groupId?: string;
  preflight?: SvgPreflight;
  linkFrom?: ArtboardLinkFrom;
}

function checkRevision(document: SvgCanvasDocument, expected?: number): void {
  if (expected !== undefined && (!Number.isSafeInteger(expected) || expected < 1)) {
    throw new SvgStoreError('expectedRevision 必须为正整数。', 400, 'INVALID_ARGS');
  }
  if (expected !== undefined && document.revision !== expected) {
    throw new SvgStoreError('画布版本已变化，请刷新后再保存。', 409, 'REVISION_CONFLICT', {
      canvasId: document.id,
      revision: document.revision,
      expectedRevision: expected,
    });
  }
}

function mergeTargetRevision(
  document: SvgCanvasDocument,
  expected: number | undefined,
  targetRevision: number | undefined,
  blocked = false
) {
  if (
    !blocked &&
    expected !== undefined &&
    Number.isSafeInteger(expected) &&
    expected >= 1 &&
    expected < document.revision &&
    targetRevision !== undefined &&
    targetRevision <= expected
  ) {
    return { mergedFromRevision: expected };
  }
  checkRevision(document, expected);
  return {};
}

export type SvgCanvasFilesTarget =
  | { mode: 'project'; projectRoot: string }
  | { mode: 'standalone'; baseDir: string };

export interface ArtboardInlinePayload {
  id: string;
  contentHash: string;
  etag: string;
  svg: string;
  viewBox: SvgViewBox;
  layers: SvgLayerSummary[];
  capabilities: SvgCapabilities;
  qa: SvgQaSummary;
  spec?: SvgAssetSpec;
}

const MAX_SPEC_BYTES = 256 * 1024;
const MAX_CANVAS_PLUGINS = 24;
const MAX_PLUGIN_FILES = 256;
const PLUGIN_VERSION_PATTERN = /^[0-9a-f]{12}$/;
const PLUGIN_HISTORY_FILE = '.versions.json';
const PLUGIN_CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

type PluginBundle = SvgCanvasBundleV1['plugins'][string];
const SAFE_VIDEO_NAME_PATTERN = /^[a-zA-Z0-9._-]+\.(mp4|webm|mov)$/i;
const stagePluginUndo = new Map<string, { bundle: PluginBundle; stageIds: Set<string> }>();
type PluginInput = Pick<SvgCanvasPluginManifest, 'id' | 'name'> &
  Partial<SvgCanvasPluginManifest> & { files: Record<string, string> };

function asRecord(raw: unknown): Record<string, unknown> | undefined {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : undefined;
}

function pluginError(message: string): never {
  throw new SvgStoreError(message, 400, 'INVALID_PLUGIN');
}

function bundleError(message: string): never {
  throw new SvgStoreError(message, 400, 'INVALID_BUNDLE');
}

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function pluginManifest(raw: unknown): SvgCanvasPluginManifest {
  const input = asRecord(raw);
  if (!input || !validatePluginId(input.id)) pluginError('插件 ID 无效。');
  const {
    id,
    name,
    version = '1.0.0',
    entry = 'index.html',
    description,
    author,
    capabilities,
  } = input;
  if (typeof name !== 'string' || !name.trim() || name.length > 100) {
    pluginError('插件名称不能为空且最多 100 字符。');
  }
  if (typeof version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,47}$/.test(version)) {
    pluginError('插件版本无效。');
  }
  if (!validatePluginRelPath(entry) || entry.toLowerCase() === 'manifest.json') {
    pluginError('插件入口路径无效。');
  }
  if (
    (description !== undefined && (typeof description !== 'string' || description.length > 2000)) ||
    (author !== undefined && (typeof author !== 'string' || author.length > 120)) ||
    (capabilities !== undefined &&
      (!Array.isArray(capabilities) ||
        capabilities.length > 32 ||
        capabilities.some((value) => typeof value !== 'string' || value.length > 80)))
  ) {
    pluginError('插件描述、作者或能力声明无效。');
  }
  return {
    id,
    name: name.trim(),
    version,
    entry,
    ...(description === undefined ? {} : { description }),
    ...(author === undefined ? {} : { author }),
    ...(capabilities === undefined ? {} : { capabilities: [...capabilities] as string[] }),
  };
}

function pluginBundle(manifest: SvgCanvasPluginManifest, rawFiles: unknown): PluginBundle {
  const inputFiles = asRecord(rawFiles);
  if (!inputFiles) pluginError('插件文件清单无效。');
  const entries = Object.entries(inputFiles);
  if (!entries.length || entries.length > MAX_PLUGIN_FILES) {
    pluginError('插件文件清单为空或超过文件数限制。');
  }
  const files: Record<string, string> = {};
  const paths = new Map([['manifest.json', { name: 'manifest.json', file: true }]]);
  let bytes = Buffer.byteLength(JSON.stringify(manifest));
  for (const [fileName, content] of entries) {
    if (!validatePluginRelPath(fileName) || typeof content !== 'string') {
      pluginError('插件文件路径或内容无效。');
    }
    const segments = fileName.split('/');
    for (let length = 1; length <= segments.length; length += 1) {
      const name = segments.slice(0, length).join('/');
      const file = length === segments.length;
      const key = name.toLowerCase();
      const previous = paths.get(key);
      if (previous && (previous.file || file || previous.name !== name)) {
        pluginError('插件文件路径重复、大小写不一致或覆盖保留路径。');
      }
      paths.set(key, { name, file });
    }
    bytes += Buffer.byteLength(content);
    if (bytes > MAX_SVG_CANVAS_PLUGIN_BYTES) {
      throw new SvgStoreError('单个插件不能超过 2 MiB。', 413, 'STORAGE_LIMIT');
    }
    files[fileName] = content;
  }
  if (!hasOwn(files, manifest.entry)) pluginError('插件入口文件不存在。');
  return { manifest, files };
}

function pluginBundleHash({ files, manifest }: PluginBundle): string {
  const entries = Object.entries({ ...files, 'manifest.json': JSON.stringify(manifest) });
  entries.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0, 12);
}

function snapshotDiffFrames(value: unknown): number[] {
  if (value === undefined) return [0];
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 8 ||
    !value.every(
      (ms) => typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 && ms <= 3_600_000
    )
  ) {
    throw new SvgStoreError(
      'times_ms 必须包含 1 至 8 个 0..3600000 的毫秒时间。',
      400,
      'INVALID_ARGS'
    );
  }
  return value;
}

function snapshotDiffCrop(value: unknown): SvgWorldRect {
  if (value === undefined) return { x: 0, y: 0, width: 1, height: 1 };
  const crop = asRecord(value);
  const { x, y, width, height } = crop ?? {};
  if (
    !crop ||
    Object.keys(crop).length !== 4 ||
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    ![x, y, width, height].every(Number.isFinite) ||
    x < 0 ||
    y < 0 ||
    width <= 0 ||
    height <= 0 ||
    x + width > 1 ||
    y + height > 1
  ) {
    throw new SvgStoreError('crop 必须是位于 0..1 画框内的正尺寸归一化矩形。', 400, 'INVALID_ARGS');
  }
  return { x, y, width, height };
}

function blitSnapshotCell(
  sheet: SnapshotRaster,
  frame: SnapshotRaster,
  crop: SvgWorldRect,
  cell: SvgWorldRect
) {
  const ratio = (frame.width * crop.width) / (frame.height * crop.height);
  const width = Math.max(1, Math.round(Math.min(cell.width, cell.height * ratio)));
  const height = Math.max(1, Math.round(Math.min(cell.height, cell.width / ratio)));
  const x = cell.x + Math.floor((cell.width - width) / 2);
  const y = cell.y + Math.floor((cell.height - height) / 2);
  const sample = (index: number, size: number, origin: number, fraction: number, extent: number) =>
    Math.min(extent - 1, Math.floor((origin + ((index + 0.5) / size) * fraction) * extent));
  const columns = Array.from(
    { length: width },
    (_, col) => sample(col, width, crop.x, crop.width, frame.width) * 4
  );
  for (let row = 0; row < height; row++) {
    const source = sample(row, height, crop.y, crop.height, frame.height) * frame.width * 4;
    const target = ((y + row) * sheet.width + x) * 4;
    for (let col = 0; col < columns.length; col++) {
      sheet.data.writeUInt32LE(frame.data.readUInt32LE(source + columns[col]), target + col * 4);
    }
  }
}

function assertBundleBytes(bytes: number): void {
  if (bytes > MAX_SVG_CANVAS_BUNDLE_BYTES) {
    throw new SvgStoreError('画布包不能超过 24 MiB。', 413, 'STORAGE_LIMIT');
  }
}

function checkBundleSize(raw: unknown): void {
  let bytes: number;
  try {
    bytes = Buffer.byteLength(JSON.stringify(raw));
  } catch {
    bundleError('画布包必须为有效 JSON。');
  }
  assertBundleBytes(bytes);
}

function storedStat(target: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function assertUuid(value: string, label: string): void {
  if (typeof value !== 'string' || value.length !== 36 || !UUID_PATTERN.test(value)) {
    throw new SvgStoreError(`${label}无效。`, 400, 'INVALID_ID');
  }
}

function normalizeUuid(value: string, label: string): string {
  assertUuid(value, label);
  return value.toLowerCase();
}

function finiteInRange(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new SvgStoreError(`${label}超出有效范围。`, 400, 'INVALID_DOCUMENT');
  }
  return Math.round(value * 100) / 100;
}

function normalizePosixRelative(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+/, '').trim();
}

function slugifyFileName(raw: string): string {
  const stripped = raw
    .replace(/\.svg$/i, '')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return stripped || 'untitled';
}

function stripExtension(name: string): string {
  return name.replace(/\.svg$/i, '').trim() || '未命名 SVG';
}

const ITEM_ID_PATTERN = REVIEW_ITEM_ID;

function normalizeCanvasGuides(raw: unknown): SvgCanvasGuide[] {
  if (!Array.isArray(raw)) return [];
  const guides = new Map<string, SvgCanvasGuide>();
  for (const value of raw) {
    const guide = asRecord(value);
    if (
      !guide ||
      typeof guide.id !== 'string' ||
      !ITEM_ID_PATTERN.test(guide.id) ||
      (guide.axis !== 'x' && guide.axis !== 'y') ||
      typeof guide.position !== 'number' ||
      !Number.isFinite(guide.position)
    )
      continue;
    guides.set(guide.id, { id: guide.id, axis: guide.axis, position: guide.position });
  }
  return [...guides.values()];
}
const SAFE_COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$|^rgba?\([0-9.,\s%]+\)$/;
const MAX_CANVAS_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_CANVAS_REFERENCE_BYTES = 16 * MAX_CANVAS_IMAGE_BYTES;
const MAX_CANVAS_IMAGE_SIDE = 8192;
const MAX_CANVAS_IMAGE_PIXELS = 36_000_000;
const IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const EXT_TO_IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

function groupColor(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 48) return;
  const color = value.trim();
  if (
    /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ||
    Object.prototype.hasOwnProperty.call(MAKER_DESIGN_TOKENS.palette, color)
  )
    return color;
  if (/^#[0-9a-f]{8}$/i.test(color)) return color.slice(0, 7);
  const rgba =
    /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0?(?:\.\d+)|[01](?:\.0+)?)\s*\)$/i.exec(
      color
    );
  if (!rgba) return;
  const channels = rgba.slice(1, 4).map(Number);
  if (channels.some((channel) => channel > 255)) return;
  return '#' + channels.map((channel) => channel.toString(16).padStart(2, '0')).join('');
}

function normalizeCanvasGroups(raw: unknown): SvgCanvasGroup[] {
  if (!Array.isArray(raw)) return [];
  if (raw.length > 64)
    throw new SvgStoreError('单张画布最多包含 64 个分组。', 400, 'INVALID_DOCUMENT');
  const seen = new Set<string>();
  const out: SvgCanvasGroup[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const g = entry as Record<string, unknown>;
    const id = typeof g.id === 'string' ? g.id.trim() : '';
    if (!ITEM_ID_PATTERN.test(id) || seen.has(id)) continue;
    seen.add(id);
    const color = groupColor(g.color);
    out.push({
      id,
      name: sanitizeSvgTitle(g.name, `分组 ${out.length + 1}`).slice(0, 64),
      ...(color ? { color } : {}),
      ...(g.collapsed === true ? { collapsed: true } : {}),
      ...(g.locked === true ? { locked: true } : {}),
    });
  }
  return out;
}

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.round(Math.max(min, Math.min(max, raw)) * 100) / 100;
}

function safeColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return SAFE_COLOR_PATTERN.test(trimmed) ? trimmed : undefined;
}

function normalizeCanvasItems(raw: unknown, validGroupIds?: ReadonlySet<string>): SvgCanvasItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SvgCanvasItem[] = [];
  for (const entry of raw) {
    if (out.length >= MAX_SVG_CANVAS_ITEMS) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!ITEM_ID_PATTERN.test(id) || seen.has(id)) continue;
    const x = clampNum(item.x, MIN_COORD, MAX_COORD, 0);
    const y = clampNum(item.y, MIN_COORD, MAX_COORD, 0);
    const width = clampNum(item.width, 8, MAX_SIZE, 160);
    const height = clampNum(item.height, 8, MAX_SIZE, 64);
    const color = safeColor(item.color);
    const groupId =
      typeof item.groupId === 'string' &&
      ITEM_ID_PATTERN.test(item.groupId.trim()) &&
      (!validGroupIds || validGroupIds.has(item.groupId.trim()))
        ? item.groupId.trim()
        : undefined;
    const groupProp = { ...(groupId ? { groupId } : {}), ...optionalLocked(item.locked) };

    if (item.type === 'frame') {
      seen.add(id);
      out.push({
        id,
        type: 'frame',
        title: sanitizeSvgTitle(item.title, '分区'),
        x,
        y,
        width: Math.max(80, width),
        height: Math.max(60, height),
        ...(color ? { color } : {}),
        ...groupProp,
      });
    } else if (item.type === 'text') {
      seen.add(id);
      const text = typeof item.text === 'string' ? item.text.slice(0, 2000) : '';
      const fontSize = clampNum(item.fontSize, 10, 96, 18);
      out.push({
        id,
        type: 'text',
        x,
        y,
        width: Math.max(40, width),
        height: Math.max(24, height),
        text,
        fontSize,
        ...(color ? { color } : {}),
        ...groupProp,
      });
    } else if (item.type === 'note') {
      seen.add(id);
      const text = typeof item.text === 'string' ? item.text.slice(0, 2000) : '';
      out.push({
        id,
        type: 'note',
        x,
        y,
        width: Math.max(100, width),
        height: Math.max(80, height),
        text,
        ...(color ? { color } : {}),
        ...groupProp,
      });
    } else if (item.type === 'pen') {
      if (!Array.isArray(item.points) || item.points.length < 2) continue;
      const points: Array<[number, number]> = [];
      for (const pt of item.points.slice(0, 1000)) {
        if (
          Array.isArray(pt) &&
          pt.length >= 2 &&
          typeof pt[0] === 'number' &&
          typeof pt[1] === 'number' &&
          Number.isFinite(pt[0]) &&
          Number.isFinite(pt[1])
        ) {
          points.push([
            clampNum(pt[0], -MAX_SIZE, MAX_SIZE, 0),
            clampNum(pt[1], -MAX_SIZE, MAX_SIZE, 0),
          ]);
        }
      }
      if (points.length < 2) continue;
      seen.add(id);
      out.push({
        id,
        type: 'pen',
        x,
        y,
        width,
        height,
        points,
        strokeWidth: clampNum(item.strokeWidth, 1, 24, 3),
        ...(color ? { color } : {}),
        ...groupProp,
      });
    } else if (item.type === 'rectangle') {
      seen.add(id);
      out.push({
        id,
        type: 'rectangle',
        x,
        y,
        width,
        height,
        strokeWidth: clampNum(item.strokeWidth, 1, 24, 3),
        ...(color ? { color } : {}),
        ...groupProp,
      });
    } else if (item.type === 'arrow') {
      const fromRaw = Array.isArray(item.from) ? item.from : [0, 0];
      const toRaw = Array.isArray(item.to) ? item.to : [120, 0];
      const style = SVG_ARROW_STYLES.find((value) => value === item.style);
      seen.add(id);
      const label =
        typeof item.label === 'string' && item.label.trim()
          ? item.label
              .replace(/[\r\n\t]+/g, ' ')
              .trim()
              .slice(0, 80)
          : undefined;
      out.push({
        id,
        type: 'arrow',
        x,
        y,
        width,
        height,
        from: [
          clampNum(fromRaw[0], -MAX_SIZE, MAX_SIZE, 0),
          clampNum(fromRaw[1], -MAX_SIZE, MAX_SIZE, 0),
        ],
        to: [
          clampNum(toRaw[0], -MAX_SIZE, MAX_SIZE, 120),
          clampNum(toRaw[1], -MAX_SIZE, MAX_SIZE, 0),
        ],
        strokeWidth: clampNum(item.strokeWidth, 1, 16, 2.5),
        ...(style ? { style } : {}),
        ...(color ? { color } : {}),
        ...(label ? { label } : {}),
        ...groupProp,
      });
    } else if (item.type === 'stamp') {
      seen.add(id);
      const stampId =
        typeof item.stampId === 'string' && /^[a-z0-9_-]{1,24}$/i.test(item.stampId.trim())
          ? item.stampId.trim()
          : 'approve';
      const label = sanitizeSvgTitle(item.label, '✓ 通过').slice(0, 24);
      const review = normalizeStampReview(item.review);
      out.push({
        id,
        type: 'stamp',
        x,
        y,
        width: Math.max(64, width),
        height: Math.max(28, height),
        stampId,
        label,
        ...(review ? { review } : {}),
        rotation: clampNum(item.rotation, -45, 45, -4),
        ...(color ? { color } : {}),
        ...groupProp,
      });
    } else if (item.type === 'image') {
      const imagePath = typeof item.imagePath === 'string' ? item.imagePath.trim() : '';
      const status = (['ready', 'generating', 'failed', 'stopped'] as const).find(
        (entry) => entry === item.status
      );
      const slotDraft = normalizeImageSlotDraft(item.slotDraft);
      if (
        !SAFE_IMAGE_NAME_PATTERN.test(imagePath) &&
        !(
          imagePath === '' &&
          (status === 'generating' || status === 'failed' || status === 'stopped' || slotDraft)
        )
      )
        continue;
      const adjustments = normalizeImageAdjustments(item.adjustments);
      const generation = normalizeImageGeneration(item.generation);
      const assetHash = normalizeImageAssetHash(item.assetHash);
      const crop = normalizeImageCrop(item.crop);
      const mutationRevision = reviewRevision(item.mutationRevision);
      seen.add(id);
      const name =
        typeof item.name === 'string' && item.name.trim()
          ? sanitizeSvgTitle(item.name, '参考图').slice(0, 64)
          : undefined;
      const naturalWidth = clampNum(item.naturalWidth, 1, 16384, width);
      const naturalHeight = clampNum(item.naturalHeight, 1, 16384, height);
      const opacity = clampNum(item.opacity, 0.05, 1, 1);
      out.push({
        id,
        type: 'image',
        x,
        y,
        width: Math.max(24, width),
        height: Math.max(24, height),
        imagePath,
        ...(status ? { status } : {}),
        ...(adjustments ? { adjustments } : {}),
        ...(generation ? { generation } : {}),
        ...(assetHash ? { assetHash } : {}),
        ...(crop ? { crop } : {}),
        ...(slotDraft ? { slotDraft } : {}),
        ...(mutationRevision ? { mutationRevision } : {}),
        ...(name ? { name } : {}),
        naturalWidth,
        naturalHeight,
        ...(opacity < 1 ? { opacity } : {}),
        ...groupProp,
      });
    } else if (item.type === 'video') {
      const videoPath = typeof item.videoPath === 'string' ? item.videoPath.trim() : '';
      const status = (['ready', 'generating', 'failed', 'stopped'] as const).find(
        (entry) => entry === item.status
      );
      const rawDraft = asRecord(item.slotDraft);
      const slotDraft: SvgVideoSlotDraft | undefined = rawDraft
        ? {
            prompt: typeof rawDraft.prompt === 'string' ? rawDraft.prompt.slice(0, 2000) : '',
            provider:
              rawDraft.provider === 'maker' ||
              rawDraft.provider === 'mcp' ||
              rawDraft.provider === 'local'
                ? rawDraft.provider
                : 'maker',
            mode:
              rawDraft.mode === 'text_to_video' ||
              rawDraft.mode === 'first_frame' ||
              rawDraft.mode === 'first_last_frame' ||
              rawDraft.mode === 'multi_modal_reference'
                ? rawDraft.mode
                : 'first_frame',
            ...(typeof rawDraft.model === 'string' && rawDraft.model.trim()
              ? { model: rawDraft.model.trim().slice(0, 32) }
              : {}),
            durationSec: clampNum(rawDraft.durationSec, 1, 60, 4),
            ratio: typeof rawDraft.ratio === 'string' ? rawDraft.ratio.slice(0, 24) : 'adaptive',
            ...(typeof rawDraft.resolution === 'string' && rawDraft.resolution.trim()
              ? { resolution: rawDraft.resolution.trim().slice(0, 16) }
              : {}),
            referenceItemIds: Array.isArray(rawDraft.referenceItemIds)
              ? rawDraft.referenceItemIds
                  .filter((x): x is string => typeof x === 'string')
                  .slice(0, 30)
              : [],
            updatedAt:
              typeof rawDraft.updatedAt === 'string'
                ? rawDraft.updatedAt
                : new Date().toISOString(),
          }
        : undefined;
      if (
        !SAFE_VIDEO_NAME_PATTERN.test(videoPath) &&
        !(
          videoPath === '' &&
          (status === 'generating' || status === 'failed' || status === 'stopped' || slotDraft)
        )
      ) {
        continue;
      }
      const rawGen = asRecord(item.generation);
      const generation: SvgVideoGenerationMeta | undefined = rawGen
        ? {
            ...(typeof rawGen.prompt === 'string' ? { prompt: rawGen.prompt.slice(0, 2000) } : {}),
            ...(rawGen.provider === 'maker' ||
            rawGen.provider === 'mcp' ||
            rawGen.provider === 'local'
              ? { provider: rawGen.provider }
              : {}),
            ...(rawGen.mode === 'text_to_video' ||
            rawGen.mode === 'first_frame' ||
            rawGen.mode === 'first_last_frame' ||
            rawGen.mode === 'multi_modal_reference'
              ? { mode: rawGen.mode }
              : {}),
            ...(typeof rawGen.model === 'string' ? { model: rawGen.model.slice(0, 32) } : {}),
            ...(typeof rawGen.durationSec === 'number' && Number.isFinite(rawGen.durationSec)
              ? { durationSec: clampNum(rawGen.durationSec, 1, 600, 4) }
              : {}),
            ...(typeof rawGen.ratio === 'string' ? { ratio: rawGen.ratio.slice(0, 24) } : {}),
            ...(typeof rawGen.resolution === 'string'
              ? { resolution: rawGen.resolution.slice(0, 16) }
              : {}),
            ...(typeof rawGen.taskId === 'string' && rawGen.taskId.trim()
              ? { taskId: rawGen.taskId.trim().slice(0, 128) }
              : {}),
            ...(rawGen.remoteStatus === 'pending' ||
            rawGen.remoteStatus === 'succeeded' ||
            rawGen.remoteStatus === 'failed'
              ? { remoteStatus: rawGen.remoteStatus }
              : {}),
            ...(typeof rawGen.credits === 'number' && Number.isFinite(rawGen.credits)
              ? { credits: rawGen.credits }
              : {}),
            ...(typeof rawGen.nextQueryAt === 'string' ? { nextQueryAt: rawGen.nextQueryAt } : {}),
            ...(typeof rawGen.sourceItemId === 'string'
              ? { sourceItemId: rawGen.sourceItemId }
              : {}),
            ...(Array.isArray(rawGen.refs)
              ? { refs: rawGen.refs as SvgVideoReferenceSnapshot[] }
              : {}),
            ...(typeof rawGen.attemptId === 'string' ? { attemptId: rawGen.attemptId } : {}),
            ...(typeof rawGen.paidAttemptId === 'string'
              ? { paidAttemptId: rawGen.paidAttemptId }
              : {}),
            ...(typeof rawGen.requestId === 'string' ? { requestId: rawGen.requestId } : {}),
            ...(typeof rawGen.startedAt === 'string' ? { startedAt: rawGen.startedAt } : {}),
            ...(typeof rawGen.updatedAt === 'string' ? { updatedAt: rawGen.updatedAt } : {}),
            ...(typeof rawGen.error === 'string' ? { error: rawGen.error.slice(0, 600) } : {}),
            ...(typeof rawGen.executionState === 'string'
              ? { executionState: rawGen.executionState as SvgVideoExecutionState }
              : {}),
            ...(typeof rawGen.deliveryState === 'string'
              ? { deliveryState: rawGen.deliveryState as SvgVideoDeliveryState }
              : {}),
            ...(typeof rawGen.recoverable === 'boolean' ? { recoverable: rawGen.recoverable } : {}),
            ...(typeof rawGen.stopWaiting === 'boolean' ? { stopWaiting: rawGen.stopWaiting } : {}),
            ...(typeof rawGen.externalSource === 'string'
              ? { externalSource: rawGen.externalSource.slice(0, 64) }
              : {}),
          }
        : undefined;
      const assetHash = normalizeImageAssetHash(item.assetHash);
      const mutationRevision = reviewRevision(item.mutationRevision);
      seen.add(id);
      const name =
        typeof item.name === 'string' && item.name.trim()
          ? sanitizeSvgTitle(item.name, '视频素材').slice(0, 64)
          : undefined;
      const naturalWidth = clampNum(item.naturalWidth, 1, 16384, width);
      const naturalHeight = clampNum(item.naturalHeight, 1, 16384, height);
      const durationSec =
        typeof item.durationSec === 'number' &&
        Number.isFinite(item.durationSec) &&
        item.durationSec > 0
          ? Math.round(item.durationSec * 100) / 100
          : undefined;
      out.push({
        id,
        type: 'video',
        x,
        y,
        width: Math.max(80, width),
        height: Math.max(60, height),
        videoPath,
        ...(typeof item.posterPath === 'string' && SAFE_IMAGE_NAME_PATTERN.test(item.posterPath)
          ? { posterPath: item.posterPath }
          : {}),
        ...(status ? { status } : {}),
        ...(generation ? { generation } : {}),
        ...(assetHash ? { assetHash } : {}),
        ...(slotDraft ? { slotDraft } : {}),
        ...(mutationRevision ? { mutationRevision } : {}),
        ...(name ? { name } : {}),
        naturalWidth,
        naturalHeight,
        ...(durationSec !== undefined ? { durationSec } : {}),
        ...(typeof item.muted === 'boolean' ? { muted: item.muted } : {}),
        ...(typeof item.loop === 'boolean' ? { loop: item.loop } : {}),
        ...groupProp,
      });
    } else if (item.type === 'sandbox') {
      seen.add(id);
      out.push({
        id,
        type: 'sandbox',
        x,
        y,
        width: Math.max(320, width),
        height: Math.max(240, height),
        spec: normalizeSandboxSpec(item.spec),
        ...groupProp,
      });
    }
  }
  return out;
}

export class SvgCanvasFiles {
  readonly mode: 'project' | 'standalone';
  private readonly root: string;
  private readonly canvasRootRelative: string;
  private async withStorageLock<T>(key: string, operation: () => T | Promise<T>): Promise<T> {
    this.assertStorageShape();
    await this.assertIgnored();
    const filename = path.join(this.canvasRootAbsolute(true)!, key + '.lock');
    const pending = canvasWriteQueues.get(filename) ?? Promise.resolve();
    const task = pending
      .catch(() => {})
      .then(async () => {
        const ownerToken = randomUUID();
        let acquired = false;
        for (let attempt = 0; !acquired && attempt < 80; attempt += 1) {
          acquired = createOwnedLock(filename, ownerToken);
          if (!acquired && !tryReclaimStaleLock(filename))
            await delay(Math.min(100, 15 + attempt * 5));
        }
        if (!acquired) {
          throw new SvgStoreError('画布正在写入，请稍后重试。', 409, 'CANVAS_BUSY');
        }
        try {
          try {
            cleanupReclaimHistory(filename, ownerToken);
          } catch {
            // Lock housekeeping is retried on subsequent acquisitions.
          }
          return await operation();
        } finally {
          releaseOwnedLock(filename, ownerToken);
        }
      });
    canvasWriteQueues.set(filename, task);
    try {
      return await task;
    } finally {
      if (canvasWriteQueues.get(filename) === task) canvasWriteQueues.delete(filename);
    }
  }

  private withCanvasLock<T>(canvasId: string, operation: () => T | Promise<T>): Promise<T> {
    const canonical = normalizeUuid(canvasId, '画布标识');
    return this.withStorageLock(canonical, () => {
      if (!this.recoverPendingTransaction(canonical)) {
        throw new SvgStoreError('画布事务尚未清理，请稍后重试。', 409, 'CANVAS_BUSY');
      }
      return operation();
    });
  }

  private async withCanvasRead<T>(
    canvasId: string,
    read: (canonicalId: string, optimistic: boolean) => T
  ): Promise<T> {
    this.assertStorageShape();
    const canonical = normalizeUuid(canvasId, '画布标识');
    const folder = this.canvasRootAbsolute(false);
    if (!folder) return read(canonical, false);
    const txPath = path.join(folder, `${canonical}.tx.json`);
    const readLocked = () =>
      this.withStorageLock(canonical, () => {
        // Recovery can finish restoring the snapshot while cleanup remains pending.
        this.recoverPendingTransaction(canonical);
        return read(canonical, false);
      });
    if (storedStat(txPath)) return readLocked();

    const docPath = path.join(folder, `${canonical}.json`);
    const before = storedStat(docPath);
    const changed = () => {
      if (storedStat(txPath)) return true;
      const after = storedStat(docPath);
      return before && after ? !sameFileVersion(before, after) : before !== after;
    };
    let result: T;
    try {
      result = read(canonical, true);
    } catch (error) {
      if (error instanceof CanvasSnapshotMismatch || changed()) return readLocked();
      throw error;
    }
    return changed() ? readLocked() : result;
  }

  private withDocumentSnapshot<T>(
    canvasId: string,
    read: (document: SvgCanvasDocument, optimistic: boolean) => T,
    refreshSvgMeta = false,
    readOnlyCached = false
  ): Promise<T> {
    return this.withCanvasRead(canvasId, (id, optimistic) => {
      const file = this.canvasFilePath(id);
      const before = storedStat(file);
      let document: SvgCanvasDocument;
      if (!refreshSvgMeta && readOnlyCached && before?.isFile()) {
        const cached = documentSnapshotCache.get(file);
        if (cached && sameFileVersion(cached.version, before)) {
          document = cached.document;
        } else {
          const raw = fs.readFileSync(file, 'utf8');
          const afterRead = storedStat(file);
          if (optimistic && (!afterRead || !sameFileVersion(before, afterRead))) {
            throw new CanvasSnapshotMismatch();
          }
          document = this.parseDocument(raw, id, false, optimistic);
          lruSet(documentSnapshotCache, file, { version: before, document }, MAX_CACHED_DOCUMENTS);
        }
      } else {
        const raw = fs.readFileSync(file, 'utf8');
        document = this.parseDocument(raw, id, refreshSvgMeta, optimistic);
      }
      const result = read(document, optimistic);
      if (optimistic) {
        const after = storedStat(file);
        if (!before || !after || !sameFileVersion(before, after)) {
          documentSnapshotCache.delete(file);
          throw new CanvasSnapshotMismatch();
        }
      }
      return result;
    });
  }

  private readVerifiedSvg(svgPath: string, contentHash: string, byteSize: number) {
    const file = this.safeFile(svgPath);
    const stat = fs.statSync(file);
    if (stat.size > MAX_SVG_BYTES) {
      throw new SvgStoreError('SVG 文件超过 5 MiB 限制。', 413, 'STORAGE_LIMIT');
    }
    const cached = verifiedSvgFileCache.get(file);
    if (
      cached &&
      sameFileVersion(cached.version, stat) &&
      cached.contentHash === contentHash &&
      cached.byteSize === byteSize
    ) {
      return { file, content: cached.content };
    }
    const content = fs.readFileSync(file);
    if (
      content.length !== byteSize ||
      createHash('sha256').update(content).digest('hex') !== contentHash
    ) {
      verifiedSvgFileCache.delete(file);
      throw new CanvasSnapshotMismatch();
    }
    const afterStat = storedStat(file);
    if (afterStat && sameFileVersion(stat, afterStat)) {
      lruSet(
        verifiedSvgFileCache,
        file,
        { version: stat, contentHash, byteSize, content },
        MAX_CACHED_VERIFIED_SVGS
      );
    }
    return { file, content };
  }

  private inspectVerifiedSvg(file: string, content: Buffer, contentHash: string) {
    const cached = svgInfoCache.get(file)?.info;
    if (cached?.contentHash === contentHash) return cached;
    const info = inspectSvgStructure(content.toString('utf8'));
    this.cacheSvgInfo(file, info);
    return info;
  }

  private inspectFile(file: string): ReturnType<typeof inspectSvgStructure> {
    const version = fs.statSync(file);
    const cached = svgInfoCache.get(file);
    if (cached?.version && sameFileVersion(cached.version, version)) return cached.info;
    if (version.size > MAX_SVG_BYTES) {
      throw new SvgStoreError('SVG 文件超过 5 MiB 限制。', 413, 'STORAGE_LIMIT');
    }
    const info = inspectSvgStructure(fs.readFileSync(file, 'utf8'));
    this.cacheSvgInfo(file, info, version);
    return info;
  }

  private cacheSvgInfo(
    file: string,
    info: ReturnType<typeof inspectSvgStructure>,
    version?: fs.Stats
  ): void {
    svgInfoCache.delete(file);
    if (svgInfoCache.size >= MAX_CACHED_SVGS) {
      const oldest = svgInfoCache.keys().next().value;
      if (oldest) svgInfoCache.delete(oldest);
    }
    svgInfoCache.set(file, { version, info });
  }

  private declaredSpec(
    spec?: SvgAssetSpec,
    assembly?: SvgAssemblyConfig
  ): SvgAssetSpec | undefined {
    return spec?.source === 'explicit' || assembly ? spec : undefined;
  }

  constructor(target: SvgCanvasFilesTarget) {
    this.mode = target.mode;
    if (target.mode === 'project') {
      if (!fs.existsSync(target.projectRoot) || fs.lstatSync(target.projectRoot).isSymbolicLink()) {
        throw new SvgStoreError('项目路径无效。', 400, 'UNSAFE_PATH');
      }
      const real = fs.realpathSync(target.projectRoot);
      if (!fs.statSync(real).isDirectory()) {
        throw new SvgStoreError('项目路径不是目录。', 400, 'UNSAFE_PATH');
      }
      this.root = real;
      this.canvasRootRelative = '.maker/svg-canvases';
    } else {
      fs.mkdirSync(target.baseDir, { recursive: true });
      if (fs.lstatSync(target.baseDir).isSymbolicLink()) {
        throw new SvgStoreError('本地画布目录不能是符号链接。', 400, 'UNSAFE_PATH');
      }
      const real = fs.realpathSync(target.baseDir);
      if (!fs.statSync(real).isDirectory()) {
        throw new SvgStoreError('本地画布目录无效。', 400, 'UNSAFE_PATH');
      }
      this.root = real;
      this.canvasRootRelative = '';
    }
  }

  storageHint(): string {
    return this.mode === 'project' ? '.maker/svg-canvases' : '~/.taptap-maker/svg-canvases';
  }

  get projectRoot(): string | undefined {
    return this.mode === 'project' ? this.root : undefined;
  }

  projectSvgAssetPath(file: string): string | undefined {
    if (!this.projectRoot) return undefined;
    const relative = path.isAbsolute(file) ? path.relative(this.projectRoot, file) : file;
    const assetPath = relative.replace(/\\/g, '/');
    return assetPath.startsWith('assets/') ? assetPath : undefined;
  }

  get storageKey(): string {
    return path.resolve(this.root, this.canvasRootRelative);
  }

  private canvasRootAbsolute(create: boolean): string | undefined {
    if (!storedStat(this.root)?.isDirectory()) {
      throw new SvgStoreError('画布目录不能是符号链接。', 400, 'UNSAFE_PATH');
    }
    let current = this.root;
    for (const part of this.canvasRootRelative.split('/').filter(Boolean)) {
      current = path.join(current, part);
      const stat = storedStat(current);
      if (!stat) return create ? this.ensureDir(this.storageKey) : undefined;
      if (!stat.isDirectory()) {
        throw new SvgStoreError('画布目录不能是符号链接。', 400, 'UNSAFE_PATH');
      }
    }
    const real = fs.realpathSync(current);
    if (path.relative(current, real)) {
      throw new SvgStoreError('画布目录超出当前范围。', 400, 'UNSAFE_PATH');
    }
    return real;
  }

  private svgRelativePath(canvasId: string, nodeId: string): string {
    const prefix = this.canvasRootRelative ? `${this.canvasRootRelative}/` : '';
    return `${prefix}${canvasId}/svgs/${nodeId}.svg`;
  }

  private assertStorageShape(): void {
    const candidates =
      this.mode === 'project'
        ? ['.maker', path.join('.maker', 'svg-canvases'), 'assets', path.join('assets', 'svg')]
        : [];
    for (const relative of candidates) {
      const full = path.join(this.root, relative);
      if (fs.existsSync(full) && fs.lstatSync(full).isSymbolicLink()) {
        throw new SvgStoreError('画布或资源目录不能是符号链接。', 400, 'UNSAFE_PATH');
      }
    }
  }

  private async assertIgnored(): Promise<void> {
    if (this.mode !== 'project') return;
    let insideRepo = false;
    try {
      const { stdout } = await runGit(['rev-parse', '--is-inside-work-tree'], { cwd: this.root });
      insideRepo = stdout.trim() === 'true';
    } catch {
      return;
    }
    if (!insideRepo) return;
    try {
      await runGit(['check-ignore', '-q', '--', '.maker/svg-canvases/check.json'], {
        cwd: this.root,
      });
    } catch (error) {
      const code = error instanceof GitCommandError ? error.exitCode : undefined;
      if (code === 1) {
        throw new SvgStoreError(
          '当前项目的 .maker 目录未被 Git 忽略，已拒绝写入 SVG 画布，避免本地草稿被提交。请先在 .gitignore 中忽略 .maker。',
          409,
          'GITIGNORE_REQUIRED'
        );
      }
      throw new SvgStoreError(
        '无法确认 .maker 是否被 Git 忽略，已拒绝写入 SVG 画布。',
        409,
        'GITIGNORE_UNKNOWN'
      );
    }
  }

  private ensureDir(full: string): string {
    const relative = path.relative(this.root, full);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new SvgStoreError('目标目录超出允许范围。', 400, 'UNSAFE_PATH');
    }
    let current = this.root;
    for (const part of relative.split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      if (fs.existsSync(current)) {
        if (fs.lstatSync(current).isSymbolicLink()) {
          throw new SvgStoreError('目标目录不能是符号链接。', 400, 'UNSAFE_PATH');
        }
      } else {
        fs.mkdirSync(current);
      }
    }
    const real = fs.realpathSync(current);
    if (!inside(this.root, real) || fs.lstatSync(current).isSymbolicLink()) {
      throw new SvgStoreError('目标目录超出允许范围。', 400, 'UNSAFE_PATH');
    }
    return real;
  }

  private safeFile(relativePosix: string): string {
    const normalized = normalizePosixRelative(relativePosix);
    const parts = normalized.split('/').filter(Boolean);
    if (!parts.length || parts.some((part) => part === '.' || part === '..')) {
      throw new SvgStoreError('文件路径无效。', 400, 'UNSAFE_PATH');
    }
    let current = this.root;
    for (const part of parts) {
      current = path.join(current, part);
      if (!fs.existsSync(current)) {
        throw new SvgStoreError('文件不存在。', 404, 'NOT_FOUND');
      }
      if (fs.lstatSync(current).isSymbolicLink()) {
        throw new SvgStoreError('不支持符号链接文件。', 400, 'UNSAFE_PATH');
      }
    }
    const real = fs.realpathSync(current);
    if (!inside(this.root, real) || !fs.statSync(real).isFile()) {
      throw new SvgStoreError('文件路径无效。', 400, 'UNSAFE_PATH');
    }
    return real;
  }

  private canvasDirectory(canvasId: string, segments: string[] = []): string | undefined {
    const canonical = normalizeUuid(canvasId, '画布标识');
    const rootParts = this.canvasRootRelative.split('/').filter(Boolean);
    let current = this.root;
    for (const segment of [...rootParts, canonical, ...segments]) {
      current = path.join(current, segment);
      const stat = storedStat(current);
      if (!stat) return undefined;
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        throw new SvgStoreError('画布资源目录无效。', 400, 'UNSAFE_PATH');
      }
    }
    const real = fs.realpathSync(current);
    if (!inside(this.root, real)) {
      throw new SvgStoreError('画布资源目录超出当前范围。', 400, 'UNSAFE_PATH');
    }
    return real;
  }

  private readPluginBytes(folder: string, relPath: string): Buffer {
    if (!validatePluginRelPath(relPath)) pluginError('插件文件路径无效。');
    let current = folder;
    const parts = relPath.split('/');
    for (const [index, part] of parts.entries()) {
      current = path.join(current, part);
      const stat = storedStat(current);
      if (!stat) throw new SvgStoreError('插件文件不存在。', 404, 'NOT_FOUND');
      const last = index === parts.length - 1;
      if (stat.isSymbolicLink() || !(last ? stat.isFile() : stat.isDirectory())) {
        throw new SvgStoreError('插件文件路径无效。', 400, 'UNSAFE_PATH');
      }
      if (last && stat.size > MAX_SVG_CANVAS_PLUGIN_BYTES) {
        throw new SvgStoreError('插件文件超过容量限制。', 413, 'STORAGE_LIMIT');
      }
    }
    const real = fs.realpathSync(current);
    if (!inside(folder, real)) {
      throw new SvgStoreError('插件文件超出当前范围。', 400, 'UNSAFE_PATH');
    }
    return fs.readFileSync(real);
  }

  private readPluginManifest(folder: string, pluginId: string): SvgCanvasPluginManifest {
    const bytes = this.readPluginBytes(folder, 'manifest.json');
    let raw: unknown;
    try {
      raw = JSON.parse(bytes.toString('utf8'));
    } catch {
      pluginError('插件 manifest.json 已损坏。');
    }
    const manifest = pluginManifest(raw);
    if (manifest.id !== pluginId) pluginError('插件清单 ID 与目录不匹配。');
    return manifest;
  }

  private pluginDirectory(canvasId: string, pluginId: string): string {
    if (!validatePluginId(pluginId)) pluginError('插件 ID 无效。');
    const folder = this.canvasDirectory(canvasId, ['plugins', pluginId]);
    if (!folder) throw new SvgStoreError('插件不存在。', 404, 'NOT_FOUND');
    return folder;
  }

  private pluginIds(canvasId: string): string[] {
    const folder = this.canvasDirectory(canvasId, ['plugins']);
    return folder ? fs.readdirSync(folder).filter(validatePluginId).sort() : [];
  }

  private readPluginBundle(canvasId: string, pluginId: string): PluginBundle {
    const folder = this.pluginDirectory(canvasId, pluginId);
    const manifest = this.readPluginManifest(folder, pluginId);
    const files: Record<string, string> = {};
    let bytes = Buffer.byteLength(JSON.stringify(manifest));
    let entryCount = 0;
    const visit = (directory: string, prefix: string): void => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (!prefix && (entry.name === 'manifest.json' || entry.name === PLUGIN_HISTORY_FILE))
          continue;
        if (entry.isSymbolicLink()) {
          throw new SvgStoreError('插件文件路径无效。', 400, 'UNSAFE_PATH');
        }
        const relPath = prefix + entry.name;
        entryCount += 1;
        if (
          entryCount > MAX_PLUGIN_FILES * 16 ||
          !validatePluginRelPath(entry.isDirectory() ? relPath + '/x.txt' : relPath)
        ) {
          pluginError('插件目录超出限制或包含不安全的文件。');
        }
        if (entry.isDirectory()) {
          const nested = this.canvasDirectory(canvasId, [
            'plugins',
            pluginId,
            ...relPath.split('/'),
          ]);
          if (!nested) pluginError('插件子目录不存在。');
          visit(nested, relPath + '/');
        } else {
          if (Object.keys(files).length >= MAX_PLUGIN_FILES) pluginError('插件文件数超出限制。');
          const content = this.readPluginBytes(folder, relPath);
          bytes += content.length;
          if (bytes > MAX_SVG_CANVAS_PLUGIN_BYTES) {
            throw new SvgStoreError('单个插件不能超过 2 MiB。', 413, 'STORAGE_LIMIT');
          }
          files[relPath] = content.toString('utf8');
        }
      }
    };
    visit(folder, '');
    return pluginBundle(manifest, files);
  }

  private readPluginHistory(folder: string): Array<[string, PluginBundle]> {
    const file = path.join(folder, PLUGIN_HISTORY_FILE);
    const stat = storedStat(file);
    if (!stat) return [];
    if (!stat.isFile() || stat.size > 13 * MAX_SVG_CANVAS_PLUGIN_BYTES) {
      pluginError('插件历史文件无效。');
    }
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      pluginError('插件历史文件已损坏。');
    }
    if (!Array.isArray(raw) || raw.length > 2) pluginError('插件历史文件无效。');
    return raw.map((entry: unknown) => {
      if (
        !Array.isArray(entry) ||
        typeof entry[0] !== 'string' ||
        !PLUGIN_VERSION_PATTERN.test(entry[0])
      ) {
        pluginError('插件历史版本无效。');
      }
      const payload = asRecord(entry[1]);
      return [entry[0], pluginBundle(pluginManifest(payload?.manifest), payload?.files)];
    });
  }

  private writePluginBundle(
    folder: string,
    bundle: PluginBundle,
    previous?: PluginBundle,
    commit?: () => void
  ): void {
    const { manifest, files } = bundle;
    const target = path.join(folder, manifest.id);
    const current = storedStat(target);
    if (
      current &&
      (!current.isDirectory() ||
        current.isSymbolicLink() ||
        !inside(folder, fs.realpathSync(target)))
    ) {
      throw new SvgStoreError('不能覆盖非安全插件目录。', 400, 'UNSAFE_PATH');
    }
    const staging = fs.mkdtempSync(path.join(folder, '.plugin-new-'));
    const backup = path.join(folder, `.plugin-old-${randomUUID()}`);
    try {
      for (const [relPath, content] of Object.entries(files)) {
        const file = path.join(staging, ...relPath.split('/'));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
      }
      fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest), {
        flag: 'wx',
        mode: 0o600,
      });
      if (previous) {
        const nextHash = pluginBundleHash(bundle);
        const priorHash = pluginBundleHash(previous);
        const history = this.readPluginHistory(target).filter(
          ([hash]) => hash !== nextHash && hash !== priorHash
        );
        if (priorHash !== nextHash) history.unshift([priorHash, previous]);
        if (history.length) {
          fs.writeFileSync(
            path.join(staging, PLUGIN_HISTORY_FILE),
            JSON.stringify(history.slice(0, 2)),
            { flag: 'wx', mode: 0o600 }
          );
        }
      }
      if (current) fs.renameSync(target, backup);
      try {
        fs.renameSync(staging, target);
      } catch (error) {
        if (current) fs.renameSync(backup, target);
        throw error;
      }
      try {
        commit?.();
      } catch (error) {
        fs.renameSync(target, staging);
        if (current) fs.renameSync(backup, target);
        throw error;
      }
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
    if (current) fs.rmSync(backup, { recursive: true, force: true });
  }

  private writeLayoutWithStagePlugins(
    current: SvgCanvasDocument,
    updated: SvgCanvasDocument,
    writeLayout: () => void
  ): void {
    const priorStages = (current.items ?? []).filter((item) => item.type === 'sandbox');
    const nextStages = (updated.items ?? []).filter((item) => item.type === 'sandbox');
    const previousIds = new Set(priorStages.map((item) => item.id));
    const remainingIds = new Set(nextStages.map((item) => item.id));
    const remainingPlugins = new Set(nextStages.map((item) => item.spec.pluginId));
    const removed = new Map<string, Set<string>>();
    for (const stage of priorStages) {
      const id = stage.spec.pluginId;
      if (!id || remainingIds.has(stage.id) || remainingPlugins.has(id)) continue;
      if (!removed.has(id)) removed.set(id, new Set());
      removed.get(id)!.add(stage.id);
    }
    const restored = nextStages.filter(
      (stage) => !previousIds.has(stage.id) && stage.spec.pluginId
    );
    if (!removed.size && !restored.length) return writeLayout();
    const directory = this.canvasDirectory(updated.id, ['plugins']);
    if (!directory) return writeLayout();
    const key = (pluginId: string) => path.join(directory, pluginId);
    const moved: Array<{
      folder: string;
      backup: string;
      bundle: PluginBundle;
      stageIds: Set<string>;
    }> = [];
    const restoredFolders = new Set<string>();
    const pluginVersions = { ...updated.pluginVersions };
    try {
      for (const [pluginId, stageIds] of removed) {
        const folder = this.canvasDirectory(updated.id, ['plugins', pluginId]);
        if (!folder) continue;
        const bundle = this.readPluginBundle(updated.id, pluginId);
        const backup = path.join(directory, '.' + randomUUID() + '.deleted-plugin');
        fs.renameSync(folder, backup);
        moved.push({ folder, backup, bundle, stageIds });
        delete pluginVersions[pluginId];
      }
      for (const stage of restored) {
        const pluginId = stage.spec.pluginId!;
        const folder = key(pluginId);
        const cached = stagePluginUndo.get(folder);
        if (!cached?.stageIds.has(stage.id) || storedStat(folder)) continue;
        this.writePluginBundle(directory, cached.bundle);
        restoredFolders.add(folder);
        pluginVersions[pluginId] = pluginBundleHash(cached.bundle);
      }
      if (updated.pluginVersions || restoredFolders.size) updated.pluginVersions = pluginVersions;
      writeLayout();
    } catch (error) {
      for (const folder of restoredFolders) fs.rmSync(folder, { recursive: true, force: true });
      for (const { backup, folder } of moved.reverse()) fs.renameSync(backup, folder);
      throw error;
    }
    for (const folder of restoredFolders) stagePluginUndo.delete(folder);
    for (const { folder, backup, bundle, stageIds } of moved) {
      stagePluginUndo.set(folder, { bundle, stageIds });
      fs.rmSync(backup, { recursive: true, force: true });
    }
    // Limit retained in-memory plugin bundles. They are never listed or written to an export.
    while (stagePluginUndo.size > 48) stagePluginUndo.delete(stagePluginUndo.keys().next().value!);
  }

  private readCompanionSpec(assetPath: string): SvgAssetSpec | undefined {
    const specRel = assetPath.replace(/\.svg$/i, '.spec.json');
    if (specRel === assetPath) return undefined;
    const parts = normalizePosixRelative(specRel).split('/').filter(Boolean);
    if (parts.length < 2 || parts[0] !== 'assets') return undefined;
    let current = this.root;
    for (const part of parts) {
      current = path.join(current, part);
      if (!fs.existsSync(current)) return undefined;
      if (fs.lstatSync(current).isSymbolicLink()) {
        throw new SvgStoreError('不支持符号链接 spec 文件。', 400, 'UNSAFE_PATH');
      }
    }
    const real = fs.realpathSync(current);
    if (!inside(this.root, real) || !fs.statSync(real).isFile()) return undefined;
    const stat = fs.statSync(real);
    if (stat.size > MAX_SPEC_BYTES) {
      throw new SvgStoreError('配套 .spec.json 文件超过 256 KiB 限制。', 413, 'STORAGE_LIMIT');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(real, 'utf8'));
    } catch {
      throw new SvgStoreError(`配套控件配置 ${specRel} 不是有效的 JSON。`, 400, 'INVALID_SPEC');
    }
    const validated = validateSvgAssetSpec(parsed);
    return { ...validated, source: 'explicit' };
  }

  private resolveExplicitSpec(raw: unknown): SvgAssetSpec {
    const obj = asRecord(raw);
    return validateSvgAssetSpec(obj ? { ...obj, source: 'explicit' } : raw);
  }

  private validateAssetSvgRelative(raw: string): string {
    const normalized = normalizePosixRelative(raw);
    const parts = normalized.split('/').filter(Boolean);
    if (
      parts.length < 2 ||
      parts[0] !== 'assets' ||
      parts.some((part) => part === '.' || part === '..' || part.startsWith('.')) ||
      !/\.svg$/i.test(parts[parts.length - 1])
    ) {
      throw new SvgStoreError(
        'SVG 资源路径必须位于 assets/ 下且以 .svg 结尾。',
        400,
        'UNSAFE_PATH'
      );
    }
    return parts.join('/');
  }

  private atomicWrite(folder: string, name: string, bytes: Buffer): void {
    const finalPath = path.join(folder, name);
    const stat = storedStat(finalPath);
    if (stat && !stat.isFile()) {
      throw new SvgStoreError('不能覆盖符号链接或非常规文件。', 400, 'UNSAFE_PATH');
    }
    const temporary = path.join(folder, `.${randomUUID()}.tmp`);
    try {
      fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
      fs.renameSync(temporary, finalPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        this.tryRemoveTransactionFile(temporary);
      }
      throw error;
    }
    invalidateFileCaches(finalPath);
  }

  private canvasFilePath(canvasId: string): string {
    const canonical = normalizeUuid(canvasId, '画布标识');
    const folder = this.canvasRootAbsolute(false);
    if (!folder) throw new SvgStoreError('画布不存在。', 404, 'NOT_FOUND');
    const target = path.join(folder, `${canonical}.json`);
    if (!storedStat(target)?.isFile()) {
      throw new SvgStoreError('画布不存在。', 404, 'NOT_FOUND');
    }
    const real = fs.realpathSync(target);
    if (!inside(folder, real)) {
      throw new SvgStoreError('画布文件超出范围。', 400, 'UNSAFE_PATH');
    }
    return real;
  }

  private transactionFiles(canvasId: string, entry: CanvasTransactionEntry) {
    const canvasDir = this.canvasDirectory(canvasId);
    const dir = this.canvasDirectory(canvasId, [entry.subdir]);
    if (!canvasDir || !dir || !inside(canvasDir, dir) || dir === canvasDir) invalidTransaction();
    const regularFile = (name: string) => {
      const file = path.join(dir, name);
      const stat = storedStat(file);
      if (stat && (!stat.isFile() || !inside(dir, fs.realpathSync(file)))) invalidTransaction();
      return { file, stat };
    };
    const target = regularFile(entry.fileName);
    const backup = entry.backupName ? regularFile(entry.backupName) : undefined;
    return { dir, target, backup };
  }

  private readTransaction(txPath: string, canvasId: string, stat: fs.Stats): CanvasTransaction {
    if (!stat.isFile() || stat.size > SVG_CANVAS_JSON_LIMIT) invalidTransaction();
    let tx: CanvasTransaction;
    try {
      tx = JSON.parse(fs.readFileSync(txPath, 'utf8')) as CanvasTransaction;
    } catch {
      invalidTransaction();
    }
    if (
      tx?.canvasId !== canvasId ||
      !Number.isSafeInteger(tx.targetRevision) ||
      tx.targetRevision < 2 ||
      (tx.documentHash !== undefined &&
        (typeof tx.documentHash !== 'string' || !/^[0-9a-f]{64}$/.test(tx.documentHash))) ||
      !Array.isArray(tx.entries) ||
      tx.entries.length === 0
    ) {
      invalidTransaction();
    }
    const names = new Set<string>();
    for (const entry of tx.entries) {
      if (
        (entry?.subdir !== 'svgs' && entry?.subdir !== 'undo' && entry?.subdir !== 'images') ||
        !transactionTargetName(entry.subdir, entry.fileName) ||
        typeof entry.existed !== 'boolean' ||
        (entry.existed
          ? typeof entry.backupName !== 'string' ||
            entry.backupName.length !== 41 ||
            !entry.backupName.startsWith('.') ||
            !entry.backupName.endsWith('.bak') ||
            entry.backupName !== entry.backupName.toLowerCase() ||
            !UUID_PATTERN.test(entry.backupName.slice(1, -4))
          : entry.backupName !== undefined)
      ) {
        invalidTransaction();
      }
      const paths = [entry.fileName, entry.backupName].filter(Boolean);
      for (const name of paths) {
        const relative = entry.subdir + '/' + name;
        if (names.has(relative)) invalidTransaction();
        names.add(relative);
      }
    }
    return tx;
  }

  // Called only while holding this canvas's storage lock.
  private recoverPendingTransaction(canvasId: string): boolean {
    const folder = this.canvasRootAbsolute(false);
    if (!folder) return true;
    const txPath = path.join(folder, canvasId + '.tx.json');
    const stat = storedStat(txPath);
    if (!stat) return true;
    const tx = this.readTransaction(txPath, canvasId, stat);
    const files = tx.entries.map((entry) => this.transactionFiles(canvasId, entry));
    const docPath = this.canvasFilePath(canvasId);
    if (fs.statSync(docPath).size > SVG_CANVAS_JSON_LIMIT) invalidTransaction();
    const bytes = fs.readFileSync(docPath);
    let document: Record<string, unknown> | undefined;
    try {
      document = asRecord(JSON.parse(bytes.toString('utf8')));
    } catch {
      invalidTransaction();
    }
    const revision = document?.revision;
    if (
      typeof document?.id !== 'string' ||
      document.id.toLowerCase() !== canvasId ||
      typeof revision !== 'number' ||
      !Number.isSafeInteger(revision) ||
      revision < tx.targetRevision - 1
    ) {
      invalidTransaction();
    }
    const committed = revision >= tx.targetRevision;
    if (
      committed &&
      tx.documentHash &&
      createHash('sha256').update(bytes).digest('hex') !== tx.documentHash
    ) {
      invalidTransaction();
    }

    if (committed) {
      return this.cleanupCommittedTransaction(txPath, tx);
    }

    // Keep all backups until rollback and removal of its journal have both succeeded.
    if (files.some(({ backup }) => backup && !backup.stat)) invalidTransaction();
    for (const entry of tx.entries) {
      const { dir, target, backup } = this.transactionFiles(canvasId, entry);
      if (backup) {
        if (!backup.stat) invalidTransaction();
        this.atomicWrite(dir, entry.fileName, fs.readFileSync(backup.file));
      } else if (target.stat) {
        fs.rmSync(target.file, { force: true });
        invalidateFileCaches(target.file);
      }
    }
    fs.rmSync(txPath, { force: true });
    this.cleanupTransactionBackups(tx);
    return true;
  }

  private tryRemoveTransactionFile(file: string): boolean {
    try {
      const stat = storedStat(file);
      if (!stat) return true;
      if (!stat.isFile()) return false;
      fs.rmSync(file, { force: true });
      return true;
    } catch {
      return false;
    }
  }

  private cleanupTransactionBackups(tx: CanvasTransaction): boolean {
    let cleaned = true;
    for (const entry of tx.entries) {
      if (!entry.backupName) continue;
      try {
        const { backup } = this.transactionFiles(tx.canvasId, entry);
        if (backup && !this.tryRemoveTransactionFile(backup.file)) cleaned = false;
      } catch {
        cleaned = false;
      }
    }
    return cleaned;
  }

  private cleanupCommittedTransaction(txPath: string, tx: CanvasTransaction): boolean {
    return this.cleanupTransactionBackups(tx) && this.tryRemoveTransactionFile(txPath);
  }

  private readDocument(canvasId: string, refreshSvgMeta: boolean): SvgCanvasDocument {
    const canonical = normalizeUuid(canvasId, '画布标识');
    const file = this.canvasFilePath(canonical);
    return this.parseDocument(fs.readFileSync(file, 'utf8'), canonical, refreshSvgMeta);
  }

  private parseDocument(
    raw: string,
    canonical: string,
    refreshSvgMeta: boolean,
    optimistic?: boolean
  ): SvgCanvasDocument {
    if (Buffer.byteLength(raw) > SVG_CANVAS_JSON_LIMIT) {
      throw new SvgStoreError('画布文档过大。', 413, 'STORAGE_LIMIT');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new SvgStoreError('画布文档 JSON 已损坏。', 500, 'CORRUPT_DOCUMENT');
    }
    return this.normalizeDocument(parsed, canonical, refreshSvgMeta, optimistic);
  }

  private normalizeDocument(
    raw: unknown,
    canvasId: string,
    refreshSvgMeta: boolean,
    optimistic?: boolean
  ): SvgCanvasDocument {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new SvgStoreError('画布文档格式无效。', 400, 'INVALID_DOCUMENT');
    }
    const obj = raw as Record<string, unknown>;
    if (
      typeof obj.id === 'string' &&
      obj.id.trim() &&
      obj.id.trim().toLowerCase() !== canonicalCanvasId
    ) {
      throw new SvgStoreError('画布文档 ID 与文件路径不一致。', 500, 'CORRUPT_DOCUMENT');
    }
    const title = sanitizeSvgTitle(obj.title, '未命名画布');
    const revision =
      typeof obj.revision === 'number' && Number.isInteger(obj.revision) && obj.revision >= 1
        ? obj.revision
        : 1;
    const updatedAt =
      typeof obj.updatedAt === 'string' && !Number.isNaN(Date.parse(obj.updatedAt))
        ? obj.updatedAt
        : new Date().toISOString();
    const camera = normalizeCamera(obj.camera);
    const rawNodes = Array.isArray(obj.nodes) ? obj.nodes : [];
    if (rawNodes.length > MAX_SVG_CANVAS_NODES) {
      throw new SvgStoreError(
        `单张画布最多包含 ${MAX_SVG_CANVAS_NODES} 个 SVG 画板。`,
        400,
        'STORAGE_LIMIT'
      );
    }
    const seen = new Set<string>();
    const nodes: SvgArtboardNode[] = [];
    for (const item of rawNodes) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const n = item as Record<string, unknown>;
      if (typeof n.id !== 'string' || !UUID_PATTERN.test(n.id)) continue;
      const nodeId = n.id.toLowerCase();
      if (seen.has(nodeId)) continue;
      seen.add(nodeId);
      const rawSvgPath = typeof n.svgPath === 'string' ? normalizePosixRelative(n.svgPath) : '';
      const expectedSvgPath = this.svgRelativePath(canonicalCanvasId, nodeId);
      if (rawSvgPath.toLowerCase() !== expectedSvgPath.toLowerCase()) continue;
      const svgPath = expectedSvgPath;
      const x = finiteInRange(
        typeof n.x === 'number' ? n.x : 0,
        MIN_COORD,
        MAX_COORD,
        '画板 X 坐标'
      );
      const y = finiteInRange(
        typeof n.y === 'number' ? n.y : 0,
        MIN_COORD,
        MAX_COORD,
        '画板 Y 坐标'
      );
      const width = finiteInRange(
        typeof n.width === 'number' ? n.width : 256,
        MIN_SIZE,
        MAX_SIZE,
        '画板宽度'
      );
      const height = finiteInRange(
        typeof n.height === 'number' ? n.height : 256,
        MIN_SIZE,
        MAX_SIZE,
        '画板高度'
      );
      let viewBox =
        n.viewBox &&
        typeof n.viewBox === 'object' &&
        typeof (n.viewBox as Record<string, unknown>).width === 'number' &&
        typeof (n.viewBox as Record<string, unknown>).height === 'number'
          ? {
              minX: Number((n.viewBox as Record<string, unknown>).minX) || 0,
              minY: Number((n.viewBox as Record<string, unknown>).minY) || 0,
              width: Math.max(1, Number((n.viewBox as Record<string, unknown>).width)),
              height: Math.max(1, Number((n.viewBox as Record<string, unknown>).height)),
            }
          : { minX: 0, minY: 0, width, height };
      let byteSize = typeof n.byteSize === 'number' && n.byteSize >= 0 ? n.byteSize : 0;
      let contentHash = typeof n.contentHash === 'string' ? n.contentHash : '';
      let layers = Array.isArray(n.layers) ? (n.layers as SvgArtboardNode['layers']) : undefined;
      let capabilities =
        n.capabilities && typeof n.capabilities === 'object'
          ? (n.capabilities as SvgCapabilities)
          : undefined;
      let qa = n.qa && typeof n.qa === 'object' ? (n.qa as SvgQaSummary) : undefined;
      let spec: SvgAssetSpec | undefined;
      if (n.spec && typeof n.spec === 'object' && !Array.isArray(n.spec)) {
        try {
          spec = validateSvgAssetSpec(n.spec);
        } catch {
          /* Ignore stale/invalid stored spec */
        }
      }
      let assembly: SvgAssemblyConfig | undefined;
      if (n.assembly && typeof n.assembly === 'object' && !Array.isArray(n.assembly)) {
        try {
          assembly = validateAssemblyConfig(n.assembly, undefined, n.id);
        } catch {
          /* Ignore invalid stored assembly */
        }
      }

      if (refreshSvgMeta) {
        try {
          let structure: ReturnType<typeof inspectSvgStructure>;
          if (optimistic === undefined) {
            structure = this.inspectFile(this.safeFile(svgPath));
          } else {
            const { file, content } = this.readVerifiedSvg(svgPath, contentHash, byteSize);
            structure = this.inspectVerifiedSvg(file, content, contentHash);
          }
          const info = applySvgSpec(
            structure,
            this.declaredSpec(spec, assembly),
            assembly?.parts.length
          );
          viewBox = info.viewBox;
          byteSize = info.byteSize;
          contentHash = info.contentHash;
          layers = info.layers;
          spec = info.spec;
          capabilities = info.capabilities;
          qa = info.qa;
        } catch (error) {
          if (optimistic && error instanceof CanvasSnapshotMismatch) throw error;
          /* Preserve committed metadata if the SVG is unavailable. */
        }
      }

      const sourceAssetPath =
        typeof n.sourceAssetPath === 'string' && n.sourceAssetPath.startsWith('assets/')
          ? normalizePosixRelative(n.sourceAssetPath)
          : undefined;
      const deliveredAssetPath =
        typeof n.deliveredAssetPath === 'string' && n.deliveredAssetPath.startsWith('assets/')
          ? normalizePosixRelative(n.deliveredAssetPath)
          : undefined;

      const groupId =
        typeof n.groupId === 'string' && ITEM_ID_PATTERN.test(n.groupId.trim())
          ? n.groupId.trim()
          : undefined;

      const lastActivity = readArtboardActivity(n.lastActivity, revision);
      nodes.push({
        id: nodeId,
        type: 'svg',
        title: sanitizeSvgTitle(n.title, '未命名 SVG'),
        x,
        y,
        width,
        height,
        svgPath,
        ...(sourceAssetPath ? { sourceAssetPath } : {}),
        ...(deliveredAssetPath ? { deliveredAssetPath } : {}),
        viewBox,
        byteSize,
        contentHash,
        ...artboardReservationFields(n),
        ...(reviewRevision(n.mutationRevision)
          ? { mutationRevision: reviewRevision(n.mutationRevision) }
          : {}),
        ...(activityText(n.agentId, 80) ? { agentId: activityText(n.agentId, 80) } : {}),
        assetKind: SVG_ASSET_KINDS.find((kind) => kind === n.assetKind),
        ...(Array.isArray(n.tags) ? { tags: normalizeSvgTags(n.tags) } : {}),
        ...(n.baseFrozenHash === null ||
        (typeof n.baseFrozenHash === 'string' && /^[0-9a-f]{64}$/.test(n.baseFrozenHash))
          ? { baseFrozenHash: n.baseFrozenHash }
          : {}),
        ...artboardWorkFields(n, contentHash),
        ...(lastActivity ? { lastActivity } : {}),
        ...(typeof n.coverTimeMs === 'number' &&
        Number.isFinite(n.coverTimeMs) &&
        n.coverTimeMs >= 0
          ? { coverTimeMs: n.coverTimeMs }
          : {}),
        ...(layers ? { layers } : {}),
        ...(capabilities ? { capabilities } : {}),
        ...(qa ? { qa } : {}),
        ...(spec ? { spec } : {}),
        ...(assembly ? { assembly } : {}),
        ...(groupId ? { groupId } : {}),
        ...optionalLocked(n.locked),
      });
    }

    const groups = normalizeCanvasGroups(obj.groups);
    const validGroupIds = new Set(groups.map((g) => g.id));
    for (const node of nodes) {
      if (node.groupId && !validGroupIds.has(node.groupId)) {
        delete node.groupId;
      }
    }
    const items = normalizeCanvasItems(obj.items, validGroupIds);
    const edges = normalizeEdges(obj.edges, nodes, items, groups);
    const zOrder = normalizeZOrder(obj.zOrder, nodes, items);
    const guides = normalizeCanvasGuides(obj.guides);
    const pluginVersions = asRecord(obj.pluginVersions);

    return {
      schema: SVG_CANVAS_SCHEMA,
      id: canonicalCanvasId,
      title,
      revision,
      updatedAt,
      camera,
      nodes,
      ...(obj.tutorialReferencesRestored === true
        ? { tutorialReferencesRestored: true as const }
        : {}),
      ...(pluginVersions
        ? {
            pluginVersions: Object.fromEntries(
              Object.entries(pluginVersions).filter((entry): entry is [string, string] => {
                const [id, hash] = entry;
                return (
                  validatePluginId(id) && typeof hash === 'string' && /^[0-9a-f]{12}$/.test(hash)
                );
              })
            ),
          }
        : {}),
      ...(items.length > 0 ? { items } : {}),
      ...(groups.length > 0 ? { groups } : {}),
      ...(obj.edges !== undefined ? { edges } : {}),
      ...(zOrder && zOrder.length > 0 ? { zOrder } : {}),
      ...(guides.length > 0 ? { guides } : {}),
    };
  }

  private documentBytes(document: SvgCanvasDocument): Buffer {
    // Stamp target changes at the common commit boundary, including browser layout saves
    // and changes propagated from a source into an assembly.
    const file = path.join(this.canvasRootAbsolute(true)!, document.id + '.json');
    const previous = storedStat(file)?.isFile()
      ? (JSON.parse(fs.readFileSync(this.canvasFilePath(document.id), 'utf8')) as SvgCanvasDocument)
      : undefined;
    const stamp = <T extends { id: string; mutationRevision?: number }>(
      targets: T[],
      old: T[] = []
    ) => {
      const byId = new Map(old.map((target) => [target.id, target]));
      for (const target of targets) {
        const prior = byId.get(target.id);
        const { mutationRevision: _incoming, ...fields } = target;
        const normalized: unknown = JSON.parse(JSON.stringify(fields));
        const { mutationRevision: revision, ...priorFields } = prior ?? {};
        target.mutationRevision =
          prior && isDeepStrictEqual(normalized, priorFields) ? revision : document.revision;
      }
    };
    stamp(document.nodes, previous?.nodes);
    const images = (items?: SvgCanvasItem[]) =>
      (Array.isArray(items) ? items : []).filter(
        (item): item is SvgImageItem => item?.type === 'image'
      );
    stamp(images(document.items), images(previous?.items));
    const bytes = Buffer.from(JSON.stringify(document, null, 2) + '\n', 'utf8');
    if (bytes.length > SVG_CANVAS_JSON_LIMIT) {
      throw new SvgStoreError('画布文档超过容量限制。', 413, 'STORAGE_LIMIT');
    }
    return bytes;
  }

  private writeDocument(document: SvgCanvasDocument): void {
    const folder = this.canvasRootAbsolute(true)!;
    this.atomicWrite(folder, document.id + '.json', this.documentBytes(document));
  }

  private writeDocumentWithFiles(
    document: SvgCanvasDocument,
    files: ReadonlyMap<string, string | Buffer>
  ): void {
    if (files.size === 0) return this.writeDocument(document);

    const folder = this.canvasRootAbsolute(true)!;
    const canvasDir = path.join(folder, document.id);
    const txPath = path.join(folder, document.id + '.tx.json');
    const bytes = this.documentBytes(document);
    const entries = Array.from(files, ([file, content]) => {
      const relative = normalizePosixRelative(path.relative(canvasDir, file));
      const [subdir, fileName, ...rest] = relative.split('/');
      if (
        rest.length ||
        (subdir !== 'svgs' && subdir !== 'undo' && subdir !== 'images') ||
        !transactionTargetName(subdir, fileName)
      ) {
        invalidTransaction();
      }
      const entry: CanvasTransactionEntry = { subdir, fileName, existed: false };
      const { dir, target } = this.transactionFiles(document.id, entry);
      if (target.stat) {
        entry.existed = true;
        entry.backupName = '.' + randomUUID() + '.bak';
      }
      return { entry, dir, target, content };
    });
    const tx: CanvasTransaction = {
      canvasId: document.id,
      targetRevision: document.revision,
      documentHash: createHash('sha256').update(bytes).digest('hex'),
      entries: entries.map(({ entry }) => entry),
    };
    const writtenBackups: CanvasTransactionEntry[] = [];
    let journalWritten = false;
    let committed = false;
    try {
      for (const { entry, dir, target } of entries) {
        if (!entry.backupName) continue;
        this.atomicWrite(dir, entry.backupName, fs.readFileSync(target.file));
        writtenBackups.push(entry);
      }
      this.atomicWrite(folder, path.basename(txPath), Buffer.from(JSON.stringify(tx)));
      journalWritten = true;
      for (const { entry, dir, content } of entries) {
        this.atomicWrite(dir, entry.fileName, Buffer.from(content));
      }
      this.atomicWrite(folder, document.id + '.json', bytes);
      committed = true;
    } catch (error) {
      if (journalWritten) {
        try {
          this.recoverPendingTransaction(document.id);
        } catch {
          // Keep the journal and backups for the next locked recovery.
        }
      } else {
        this.cleanupTransactionBackups({ ...tx, entries: writtenBackups });
      }
      throw error;
    }
    if (committed) this.cleanupCommittedTransaction(txPath, tx);
  }

  private nextNodePosition(
    existing: SvgWorldRect[],
    width: number,
    height: number,
    requestedX?: number,
    requestedY?: number
  ): { x: number; y: number } {
    if (
      typeof requestedX === 'number' &&
      Number.isFinite(requestedX) &&
      typeof requestedY === 'number' &&
      Number.isFinite(requestedY)
    ) {
      return {
        x: finiteInRange(requestedX, MIN_COORD, MAX_COORD, '画板 X 坐标'),
        y: finiteInRange(requestedY, MIN_COORD, MAX_COORD, '画板 Y 坐标'),
      };
    }
    if (existing.length === 0) {
      return { x: Math.round(-width / 2), y: Math.round(-height / 2) };
    }
    let rightmost = existing[0];
    for (const node of existing) {
      if (node.x + node.width > rightmost.x + rightmost.width) {
        rightmost = node;
      }
    }
    return {
      x: Math.round(rightmost.x + rightmost.width + 56),
      y: Math.round(rightmost.y),
    };
  }

  async list(): Promise<SvgCanvasSummary[]> {
    this.assertStorageShape();
    const folder = this.canvasRootAbsolute(false);
    if (!folder) return [];
    const names = fs.readdirSync(folder).filter((name) => name.endsWith('.json'));
    const summaries: SvgCanvasSummary[] = [];
    for (const name of names) {
      const id = name.slice(0, -5);
      if (!UUID_PATTERN.test(id)) continue;
      const canonical = id.toLowerCase();
      try {
        const doc = await this.withCanvasRead(canonical, (id) => this.readDocument(id, false));
        summaries.push({
          id: doc.id,
          title: doc.title,
          revision: doc.revision,
          nodeCount: doc.nodes.length,
          updatedAt: doc.updatedAt,
        });
      } catch {
        /* Skip corrupted individual canvas files */
      }
    }
    return summaries.sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)
    );
  }

  async create(title?: string, onlyIfEmpty = false): Promise<SvgCanvasDocument> {
    this.assertStorageShape();
    await this.assertIgnored();
    const create = () => {
      const doc = emptySvgCanvas(randomUUID(), title);
      this.writeDocument(doc);
      return doc;
    };
    return this.withStorageLock('create', () => {
      if (onlyIfEmpty && this.canvasIds().length > 0) {
        throw new SvgStoreError('存储已有画布，请指定 --canvas-id。', 400, 'MISSING_CANVAS_ID');
      }
      return create();
    });
  }

  private canvasIds(): string[] {
    const folder = this.canvasRootAbsolute(false);
    return folder
      ? fs
          .readdirSync(folder)
          .filter((name) => name.endsWith('.json'))
          .map((name) => name.slice(0, -5))
          .filter((id) => UUID_PATTERN.test(id))
      : [];
  }

  async get(canvasId: string, { refreshSvgMeta = true } = {}): Promise<SvgCanvasDocument> {
    return this.withDocumentSnapshot(canvasId, (document) => document, refreshSvgMeta);
  }

  activeCanvasId(): string | undefined {
    this.assertStorageShape();
    try {
      const file = this.safeFile(
        [this.canvasRootRelative, 'activeCanvasmeta.json'].filter(Boolean).join('/')
      );
      const id: unknown = JSON.parse(fs.readFileSync(file, 'utf8')).activeCanvasId;
      if (typeof id !== 'string' || !UUID_PATTERN.test(id)) return undefined;
      this.canvasFilePath(id);
      return id.toLowerCase();
    } catch {
      return undefined;
    }
  }

  async saveCamera(canvasId: string, camera: unknown): Promise<SvgCanvasDocument> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    return this.withCanvasLock(canonicalCanvasId, () => {
      const current = this.readDocument(canonicalCanvasId, false);
      const updated = { ...current, camera: normalizeCamera(camera) };
      if (
        updated.camera.left !== current.camera.left ||
        updated.camera.top !== current.camera.top ||
        updated.camera.scale !== current.camera.scale
      )
        this.writeDocument(updated);
      this.atomicWrite(
        this.canvasRootAbsolute(true)!,
        'activeCanvasmeta.json',
        Buffer.from(
          JSON.stringify({
            activeCanvasId: canonicalCanvasId,
            updatedAt: new Date().toISOString(),
          })
        )
      );
      return updated;
    });
  }

  async getSelection(canvasId: string): Promise<SvgCanvasSelectionState | null> {
    return this.withDocumentSnapshot(canvasId, (document) => this.readSelection(document));
  }

  async inspectSelectionSnapshot(canvasId: string) {
    return this.withDocumentSnapshot(
      canvasId,
      (document) => ({ document, selection: this.readSelection(document) }),
      true
    );
  }

  private readSelection(document: SvgCanvasDocument): SvgCanvasSelectionState | null {
    const folder = this.canvasDirectory(document.id);
    if (!folder || !storedStat(path.join(folder, 'selection.json'))) return null;
    const file = this.safeFile(
      [this.canvasRootRelative, document.id, 'selection.json'].filter(Boolean).join('/')
    );
    if (fs.statSync(file).size > 128 * 1024) {
      throw new SvgStoreError('选区状态超过容量限制。', 413, 'STORAGE_LIMIT');
    }
    let record: Record<string, unknown> | undefined;
    try {
      record = asRecord(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      throw new SvgStoreError('保存的选区 JSON 无效。', 500, 'INVALID_SELECTION');
    }
    const savedAt =
      typeof record?.updatedAt === 'string' && Number.isFinite(Date.parse(record.updatedAt))
        ? record.updatedAt
        : document.updatedAt;
    return selectionState(document, record, savedAt);
  }

  async saveSelection(canvasId: string, input: unknown): Promise<SvgCanvasSelectionState> {
    if (!asRecord(input)) throw new SvgStoreError('选区必须是对象。', 400, 'INVALID_SELECTION');
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    return this.withCanvasLock(canonicalCanvasId, () => {
      const document = this.readDocument(canonicalCanvasId, false);
      const selection = selectionState(document, input, new Date().toISOString());
      const folder = this.ensureDir(path.join(this.canvasRootAbsolute(true)!, canonicalCanvasId));
      this.atomicWrite(folder, 'selection.json', Buffer.from(JSON.stringify(selection)));
      return selection;
    });
  }

  async link(canvasId: string, input: Omit<SvgCanvasEdge, 'id'>, expectedRevision?: number) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, expectedRevision);
      const [normalized] = normalizeEdges(
        [{ ...input, id: randomUUID() }],
        current.nodes,
        current.items ?? [],
        current.groups ?? []
      );
      if (!normalized) throw new SvgStoreError('连线端点不存在。', 404, 'EDGE_ENDPOINT_NOT_FOUND');
      const edges = current.edges ?? [];
      const existing = edges.find(
        (item) => item.fromId === normalized.fromId && item.toId === normalized.toId
      );
      const edge = existing ? { ...existing } : normalized;
      if (existing) {
        if (normalized.fromSide !== undefined) edge.fromSide = normalized.fromSide;
        if (normalized.toSide !== undefined) edge.toSide = normalized.toSide;
        if (input.label !== undefined) {
          if (normalized.label !== undefined) edge.label = normalized.label;
          else delete edge.label;
        }
      }
      if (existing && isDeepStrictEqual(existing, edge))
        return { document: current, edge: existing };
      const checked = normalizeEdges(
        existing
          ? edges.map((candidate) => (candidate.id === existing.id ? edge : candidate))
          : [...edges, edge],
        current.nodes,
        current.items ?? [],
        current.groups ?? []
      );
      const document = {
        ...current,
        edges: checked,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
      };
      this.writeDocument(document);
      return { document, edge };
    });
  }

  async unlink(
    canvasId: string,
    selector: { edgeId: string } | { fromId: string; toId: string },
    expectedRevision?: number
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, expectedRevision);
      const edges = current.edges ?? [];
      const endpoints = new Set(
        [...current.nodes, ...(current.items ?? []), ...(current.groups ?? [])].map(({ id }) => id)
      );
      const removed = edges.find((edge) =>
        'edgeId' in selector
          ? edge.id === selector.edgeId
          : edge.fromId === canonicalEndpoint(selector.fromId, endpoints) &&
            edge.toId === canonicalEndpoint(selector.toId, endpoints)
      );
      if (!removed) throw new SvgStoreError('连线不存在。', 404, 'EDGE_NOT_FOUND');
      const document = {
        ...current,
        edges: edges.filter((edge) => edge.id !== removed.id),
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
      };
      this.writeDocument(document);
      return { document, edge: removed };
    });
  }

  async watchCanvas(
    canvasId: string,
    onChange: (
      event: Pick<SvgCanvasDocument, 'revision' | 'updatedAt'> & { canvasId: string }
    ) => void,
    onError: () => void
  ): Promise<() => void> {
    const id = normalizeUuid(canvasId, '画布标识');
    const read = () => this.withCanvasRead(id, (canonical) => this.readDocument(canonical, false));
    const contentKey = ({ revision, updatedAt }: SvgCanvasDocument) => revision + ':' + updatedAt;
    let contentVersion = contentKey(await read());
    const file = this.canvasFilePath(id);
    const name = path.basename(file);
    let timer: NodeJS.Timeout | undefined;
    let closed = false;
    let readPending = false;
    let refreshAgain = false;

    const refresh = async () => {
      if (closed) return;
      if (readPending) {
        refreshAgain = true;
        return;
      }
      readPending = true;
      try {
        const document = await read();
        if (closed) return;
        const version = contentKey(document);
        if (version === contentVersion) return;
        contentVersion = version;
        onChange({ canvasId: id, revision: document.revision, updatedAt: document.updatedAt });
      } catch {
        if (!closed) onError();
      } finally {
        readPending = false;
        if (refreshAgain) {
          refreshAgain = false;
          void refresh();
        }
      }
    };
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 30);
    };
    const watcher = fs.watch(path.dirname(file), (_event, changed) => {
      if (!changed || changed.toLowerCase() === name.toLowerCase()) scheduleRefresh();
    });
    watcher.on('error', onError);
    // Catch a commit that happened between the initial snapshot and subscription.
    scheduleRefresh();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      watcher.close();
    };
  }

  async deleteArtboard(
    canvasId: string,
    nodeId: string,
    expectedRevision?: number,
    force = false
  ): Promise<SvgCanvasDocument> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    return this.withCanvasLock(canonicalCanvasId, () => {
      const current = this.readDocument(canonicalCanvasId, false);
      checkRevision(current, expectedRevision);
      const node = current.nodes.find((entry) => entry.id === canonicalNodeId);
      if (!node) throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
      assertEditable(node, { force });
      const dependents = current.nodes.filter((entry) =>
        entry.assembly?.parts.some((part) => part.sourceNodeId === canonicalNodeId)
      );
      if (dependents.length) {
        throw new SvgStoreError('请先移除组合画板对该部件的引用。', 409, 'ARTBOARD_IN_USE', {
          dependentNodeIds: dependents.map((entry) => entry.id),
        });
      }
      const removedPath = path.join(this.root, node.svgPath);
      const stat = storedStat(removedPath);
      const file = stat ? this.safeFile(node.svgPath) : undefined;
      const updated: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: current.nodes.filter((entry) => entry.id !== canonicalNodeId),
        ...(current.edges
          ? {
              edges: current.edges.filter(
                (edge) => edge.fromId !== canonicalNodeId && edge.toId !== canonicalNodeId
              ),
            }
          : {}),
        ...(current.items
          ? {
              items: current.items.map((item) =>
                item.type === 'sandbox' && item.spec.boundNodeIds?.includes(canonicalNodeId)
                  ? {
                      ...item,
                      spec: {
                        ...item.spec,
                        boundNodeIds: item.spec.boundNodeIds.filter((id) => id !== canonicalNodeId),
                      },
                    }
                  : item
              ),
            }
          : {}),
      };
      this.writeDocument(updated);
      if (file) {
        fs.rmSync(file, { force: true });
        invalidateFileCaches(file);
      }
      return updated;
    });
  }

  async listPlugins(canvasId: string): Promise<SvgCanvasPluginManifest[]> {
    return this.withCanvasRead(canvasId, (id) => {
      this.canvasFilePath(id);
      return this.pluginIds(id).map((pluginId) =>
        this.readPluginManifest(this.pluginDirectory(id, pluginId), pluginId)
      );
    });
  }

  async auditPlugin(canvasId: string, pluginId: string) {
    return this.withCanvasRead(canvasId, (id) => {
      const { files, manifest } = this.readPluginBundle(id, pluginId);
      return auditSvgPlugin(files, Buffer.byteLength(JSON.stringify(manifest)));
    });
  }

  async savePlugin(
    canvasId: string,
    input: PluginInput,
    options: CanvasRevisionOptions & { bindStage?: { id?: string; title?: string } } = {}
  ): Promise<SvgCanvasPluginManifest & { audit: SvgPluginAudit }> {
    const bundle = pluginBundle(pluginManifest(input), input.files);
    const audit = auditSvgPlugin(bundle.files, Buffer.byteLength(JSON.stringify(bundle.manifest)));
    const bundleHash = pluginBundleHash(bundle);
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, options.expectedRevision);
      const ids = this.pluginIds(canvasId);
      const pluginId = bundle.manifest.id;
      if (!ids.includes(pluginId) && ids.length >= MAX_CANVAS_PLUGINS) {
        throw new SvgStoreError('单张画布最多包含 24 个插件。', 413, 'STORAGE_LIMIT');
      }
      const items = [...(current.items ?? [])];
      if (options.bindStage) {
        const { id, title } = options.bindStage;
        if (id !== undefined && !ITEM_ID_PATTERN.test(id)) {
          throw new SvgStoreError('舞台 ID 无效。', 400, 'INVALID_ID');
        }
        const index = items.findIndex((item) =>
          id ? item.id === id : item.type === 'sandbox' && item.spec.pluginId === pluginId
        );
        const prior = items[index];
        if (prior && prior.type !== 'sandbox') {
          throw new SvgStoreError('该 ID 已被其他画布对象使用。', 409, 'ID_IN_USE');
        }
        if (!prior && items.length >= MAX_SVG_CANVAS_ITEMS) {
          throw new SvgStoreError('画布对象数量已达上限。', 413, 'STORAGE_LIMIT');
        }
        const width = 620;
        const height = 420;
        const stage: SvgSandboxItem = {
          ...(prior ?? {
            id: id ?? randomUUID(),
            type: 'sandbox',
            width,
            height,
            ...this.nextNodePosition(current.nodes, width, height),
          }),
          spec: normalizeSandboxSpec({
            ...prior?.spec,
            ...(prior?.spec.pluginId !== pluginId ? { pluginState: undefined } : {}),
            title: title ?? prior?.spec.title ?? bundle.manifest.name,
            sceneType: 'plugin-iframe',
            sceneUrl: undefined,
            pluginId,
            pluginEntry: bundle.manifest.entry,
          }),
        };
        if (index < 0) items.push(stage);
        else items[index] = stage;
      }
      const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
      const root = this.canvasRootAbsolute(true)!;
      const directory = this.ensureDir(path.join(root, canonicalCanvasId, 'plugins'));
      const previous = ids.includes(pluginId)
        ? this.readPluginBundle(canonicalCanvasId, pluginId)
        : undefined;
      const updated = {
        ...current,
        pluginVersions: { ...current.pluginVersions, [pluginId]: bundleHash },
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        ...(items.length ? { items } : {}),
      };
      this.writePluginBundle(directory, bundle, previous, () => this.writeDocument(updated));
      return { ...bundle.manifest, audit };
    });
  }

  async readPluginFile(
    canvasId: string,
    pluginId: string,
    relPath?: string,
    version?: string
  ): Promise<{ content: Buffer; contentType: string }> {
    const { content, contentType } = await this.readPluginAsset(
      canvasId,
      pluginId,
      relPath,
      version
    );
    return { content, contentType };
  }

  async readPluginAsset(
    canvasId: string,
    pluginId: string,
    relPath?: string,
    version?: string
  ): Promise<{ content: Buffer; contentType: string; fileName: string; bundleVersion?: string }> {
    if (!validatePluginId(pluginId) || (relPath !== undefined && !validatePluginRelPath(relPath))) {
      pluginError('插件 ID 或文件路径无效。');
    }
    const canonical = normalizeUuid(canvasId, '画布标识');
    return this.withCanvasLock(canonical, () => {
      const current = this.readDocument(canonical, false);
      const folder = this.canvasDirectory(canonical, ['plugins', pluginId]);
      const recorded = Object.getOwnPropertyDescriptor(current.pluginVersions ?? {}, pluginId)
        ?.value as string | undefined;
      // Legacy documents can bootstrap a pinned launch before their first plugin update.
      const active =
        recorded ??
        (folder ? pluginBundleHash(this.readPluginBundle(canonical, pluginId)) : undefined);
      const mismatch = () =>
        new SvgStoreError('插件版本已过期，请重新加载验收台。', 409, 'PLUGIN_VERSION_MISMATCH', {
          bundleVersion: active,
        });
      if (version !== undefined && !PLUGIN_VERSION_PATTERN.test(version)) throw mismatch();
      if (!folder) {
        if (version !== undefined) throw mismatch();
        throw new SvgStoreError('插件不存在。', 404, 'NOT_FOUND');
      }
      let fileName: string;
      let content: Buffer;
      if (version !== undefined && version !== active) {
        const historical = this.readPluginHistory(folder).find(([hash]) => hash === version)?.[1];
        if (
          !historical ||
          historical.manifest.id !== pluginId ||
          pluginBundleHash(historical) !== version
        )
          throw mismatch();
        fileName = relPath ?? historical.manifest.entry;
        const text =
          fileName === 'manifest.json'
            ? JSON.stringify(historical.manifest)
            : historical.files[fileName];
        if (typeof text !== 'string') throw new SvgStoreError('插件文件不存在。', 404, 'NOT_FOUND');
        content = Buffer.from(text);
      } else {
        fileName = relPath ?? this.readPluginManifest(folder, pluginId).entry;
        content = this.readPluginBytes(folder, fileName);
      }
      return {
        content,
        contentType: PLUGIN_CONTENT_TYPES[path.extname(fileName).toLowerCase()],
        fileName,
        bundleVersion: version ?? active,
      };
    });
  }

  async deletePlugin(
    canvasId: string,
    pluginId: string,
    expectedRevision?: number,
    onlyUnused = false
  ): Promise<void> {
    if (!validatePluginId(pluginId)) pluginError('插件 ID 无效。');
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, expectedRevision);
      if (
        onlyUnused &&
        current.items?.some((item) => item.type === 'sandbox' && item.spec.pluginId === pluginId)
      ) {
        throw new SvgStoreError('该插件仍被验收台使用。', 409, 'PLUGIN_IN_USE');
      }
      const folder = this.canvasDirectory(canvasId, ['plugins', pluginId]);
      if (!folder) return;
      const pluginVersions = { ...current.pluginVersions };
      delete pluginVersions[pluginId];
      const items = current.items?.map((item) => {
        if (item.type !== 'sandbox' || item.spec.pluginId !== pluginId) return item;
        const spec = { ...item.spec };
        delete spec.pluginId;
        delete spec.pluginEntry;
        delete spec.pluginState;
        return { ...item, spec };
      });
      const backup = path.join(path.dirname(folder), '.' + randomUUID() + '.deleted-plugin');
      fs.renameSync(folder, backup);
      try {
        this.writeDocument({
          ...current,
          pluginVersions,
          revision: current.revision + 1,
          updatedAt: new Date().toISOString(),
          ...(items ? { items } : {}),
        });
      } catch (error) {
        fs.renameSync(backup, folder);
        throw error;
      }
      fs.rmSync(backup, { recursive: true });
      stagePluginUndo.delete(folder);
    });
  }

  async copyPluginFromCanvas(
    sourceCanvasId: string,
    sourcePluginId: string,
    targetCanvasId: string,
    targetPluginId?: string
  ): Promise<SvgCanvasPluginManifest> {
    if (targetPluginId !== undefined && !validatePluginId(targetPluginId)) {
      pluginError('目标插件 ID 无效。');
    }
    const canonicalSourceId = normalizeUuid(sourceCanvasId, '来源画布标识');
    const canonicalTargetId = normalizeUuid(targetCanvasId, '目标画布标识');
    const readSource = (id: string) => {
      this.canvasFilePath(id);
      return this.readPluginBundle(id, sourcePluginId);
    };
    const source =
      canonicalSourceId === canonicalTargetId
        ? undefined
        : await this.withCanvasRead(canonicalSourceId, readSource);
    return this.withCanvasLock(canonicalTargetId, () => {
      const current = this.readDocument(canonicalTargetId, false);
      const { manifest, files } = source ?? readSource(canonicalSourceId);
      const ids = this.pluginIds(canonicalTargetId);
      let id = targetPluginId ?? sourcePluginId;
      if (targetPluginId === undefined) {
        for (let sequence = 2; ids.includes(id); sequence += 1) {
          const suffix = '-' + sequence;
          id = sourcePluginId.slice(0, 48 - suffix.length) + suffix;
        }
      } else if (ids.includes(id)) {
        return this.readPluginManifest(this.pluginDirectory(canonicalTargetId, id), id);
      }
      if (ids.length >= MAX_CANVAS_PLUGINS) {
        throw new SvgStoreError('单张画布最多包含 24 个插件。', 413, 'STORAGE_LIMIT');
      }
      const copied = pluginBundle({ ...manifest, id }, files);
      const root = this.canvasRootAbsolute(true)!;
      const folder = this.ensureDir(path.join(root, canonicalTargetId, 'plugins'));
      this.writePluginBundle(folder, copied, undefined, () => {
        this.writeDocument({
          ...current,
          revision: current.revision + 1,
          updatedAt: new Date().toISOString(),
          pluginVersions: { ...current.pluginVersions, [id]: pluginBundleHash(copied) },
        });
      });
      return copied.manifest;
    });
  }

  async exportCanvasBundle(canvasId: string): Promise<SvgCanvasBundleV1> {
    return this.withDocumentSnapshot(canvasId, (document) => this.collectCanvasBundle(document));
  }

  async copyCanvasBundle(canvasId: string, expectedRevision: number): Promise<SvgCanvasDocument> {
    return this.withCanvasLock(canvasId, () => {
      const document = this.readDocument(canvasId, false);
      checkRevision(document, expectedRevision);
      const videos = new Map<string, string>();
      const bundle = this.collectCanvasBundle(document, videos);
      const title = Array.from(bundle.title).slice(0, 76).join('') + ' 副本';
      return this.importCanvasBundleData({ ...bundle, title }, videos);
    });
  }

  private collectCanvasBundle(
    document: SvgCanvasDocument,
    localVideos?: Map<string, string>
  ): SvgCanvasBundleV1 {
    const id = document.id;
    const bundle: SvgCanvasBundleV1 = {
      format: 'maker-svg-canvas-bundle',
      version: 1,
      exportedAt: new Date().toISOString(),
      title: document.title,
      document,
      svgs: {},
      images: {},
      plugins: {},
    };
    const pluginIds = this.pluginIds(id);
    let assetBytes = 0;
    if (pluginIds.length > MAX_CANVAS_PLUGINS) {
      throw new SvgStoreError('单张画布最多包含 24 个插件。', 413, 'STORAGE_LIMIT');
    }
    for (const node of document.nodes) {
      const svg = this.readVerifiedSvg(node.svgPath, node.contentHash, node.byteSize);
      const content = svg.content.toString('utf8');
      inspectSvgStructure(content);
      bundle.svgs[node.id] = content;
      assetBytes += Buffer.byteLength(content);
      assertBundleBytes(assetBytes);
    }
    for (const item of document.items ?? []) {
      const imagePath =
        item.type === 'image'
          ? item.imagePath
          : item.type === 'video'
            ? item.posterPath
            : undefined;
      if (imagePath && !hasOwn(bundle.images, imagePath)) {
        const { content, mimeType } = this.readImageFile(id, imagePath);
        const dataBase64 = content.toString('base64');
        assetBytes += dataBase64.length;
        assertBundleBytes(assetBytes);
        bundle.images[imagePath] = { mimeType, dataBase64 };
      }
      if (
        item.type !== 'video' ||
        !item.videoPath ||
        localVideos?.has(item.videoPath) ||
        (bundle.videos && hasOwn(bundle.videos, item.videoPath))
      )
        continue;
      const video = this.statVideoFile(this.canvasVideoFile(id, item.videoPath));
      if (localVideos) localVideos.set(item.videoPath, video.filePath);
      else {
        assetBytes += 4 * Math.ceil(video.byteSize / 3);
        assertBundleBytes(assetBytes);
        const content = fs.readFileSync(video.filePath);
        this.validateCanvasVideoAsset(item.videoPath, content, video.mimeType);
        (bundle.videos ??= {})[item.videoPath] = {
          mimeType: video.mimeType,
          dataBase64: content.toString('base64'),
        };
      }
    }
    for (const id of pluginIds) {
      bundle.plugins[id] = this.readPluginBundle(document.id, id);
      assetBytes += Buffer.byteLength(JSON.stringify(bundle.plugins[id]));
      assertBundleBytes(assetBytes);
    }
    this.validateBundleReferences(
      document,
      bundle.images,
      bundle.plugins,
      new Set(localVideos?.keys() ?? Object.keys(bundle.videos ?? {}))
    );
    checkBundleSize(bundle);
    return bundle;
  }

  private validateBundleReferences(
    document: SvgCanvasDocument,
    images: Record<string, unknown>,
    plugins: Record<string, PluginBundle>,
    videoNames?: ReadonlySet<string>
  ): void {
    for (const item of document.items ?? []) {
      if (item.type === 'image' && item.imagePath && !hasOwn(images, item.imagePath)) {
        bundleError('画布包缺少参考图片。');
      }
      if (item.type === 'sandbox' && item.spec.pluginId && !hasOwn(plugins, item.spec.pluginId)) {
        bundleError('画布包缺少舞台使用的插件。');
      }
      if (
        item.type === 'video' &&
        videoNames &&
        item.videoPath &&
        !videoNames.has(item.videoPath)
      ) {
        bundleError('画布包缺少视频文件。');
      }
      if (
        item.type === 'video' &&
        videoNames &&
        item.posterPath &&
        !hasOwn(images, item.posterPath)
      ) {
        bundleError('画布包缺少视频封面。');
      }
    }
  }

  async importCanvasBundle(rawBundle: unknown): Promise<SvgCanvasDocument> {
    return this.importCanvasBundleData(rawBundle);
  }

  private async importCanvasBundleData(
    rawBundle: unknown,
    localVideos?: ReadonlyMap<string, string>
  ): Promise<SvgCanvasDocument> {
    const bundle = asRecord(rawBundle);
    if (
      !bundle ||
      bundle.format !== 'maker-svg-canvas-bundle' ||
      bundle.version !== 1 ||
      typeof bundle.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(bundle.exportedAt)) ||
      typeof bundle.title !== 'string'
    ) {
      bundleError('不支持的画布包格式或版本。');
    }
    checkBundleSize(bundle);
    const original = asRecord(bundle.document);
    const svgSources = asRecord(bundle.svgs);
    const imageSources = asRecord(bundle.images);
    const pluginSources = asRecord(bundle.plugins);
    const videoSources = asRecord(bundle.videos);
    if (
      !original ||
      original.schema !== SVG_CANVAS_SCHEMA ||
      !Array.isArray(original.nodes) ||
      !svgSources ||
      !imageSources ||
      !pluginSources ||
      (bundle.videos !== undefined && !videoSources) ||
      (original.items !== undefined && !Array.isArray(original.items)) ||
      (original.groups !== undefined && !Array.isArray(original.groups)) ||
      (original.edges !== undefined && !Array.isArray(original.edges))
    ) {
      bundleError('画布包缺少文档或资源清单。');
    }
    const originalItems = (original.items ?? []) as unknown[];
    const originalGroups = (original.groups ?? []) as unknown[];
    if (
      original.nodes.length > MAX_SVG_CANVAS_NODES ||
      originalItems.length > MAX_SVG_CANVAS_ITEMS ||
      originalGroups.length > MAX_SVG_CANVAS_ITEMS ||
      Object.keys(imageSources).length > MAX_SVG_CANVAS_ITEMS ||
      Object.keys(videoSources ?? {}).length > MAX_SVG_CANVAS_ITEMS ||
      Object.keys(pluginSources).length > MAX_CANVAS_PLUGINS
    ) {
      throw new SvgStoreError('画布包包含过多画布对象或资源。', 413, 'STORAGE_LIMIT');
    }
    const canvasId = randomUUID();
    const svgs = new Map<string, string>();
    const nodes = original.nodes.map((raw: unknown) => {
      const node = asRecord(raw);
      if (
        !node ||
        node.type !== 'svg' ||
        typeof node.id !== 'string' ||
        !UUID_PATTERN.test(node.id) ||
        svgs.has(node.id.toLowerCase()) ||
        !hasOwn(svgSources, node.id)
      ) {
        bundleError('画布包的 SVG 画板标识无效、重复或缺少内容。');
      }
      const source = svgSources[node.id];
      if (typeof source !== 'string') bundleError('画布包 SVG 内容不是文本。');
      inspectSvgStructure(source);
      svgs.set(node.id.toLowerCase(), source);
      return {
        ...node,
        ...(node.workStatus === 'repairing'
          ? { workStatus: asRecord(node.repairTask)?.previousStatus }
          : {}),
        repairTask: undefined,
        pendingReviewId: undefined,
        pendingReviewRound: undefined,
        svgPath: this.svgRelativePath(canvasId, node.id),
        sourceAssetPath: undefined,
        deliveredAssetPath: undefined,
      };
    });
    if (Object.keys(svgSources).length !== svgs.size) bundleError('画布包包含未登记的 SVG。');
    const images = new Map<string, Buffer>();
    const imageNames = new Set<string>();
    for (const [name, raw] of Object.entries(imageSources)) {
      const payload = asRecord(raw);
      const expectedMime = EXT_TO_IMAGE_MIME[path.extname(name).slice(1).toLowerCase()];
      const data = payload?.dataBase64;
      if (
        !SAFE_IMAGE_NAME_PATTERN.test(name) ||
        imageNames.has(name.toLowerCase()) ||
        !payload ||
        payload.mimeType !== expectedMime ||
        typeof data !== 'string' ||
        !data ||
        data.length % 4 !== 0 ||
        /[^A-Za-z0-9+/=]/.test(data)
      ) {
        bundleError('画布包图片名称、类型或数据无效。');
      }
      if (data.length > Math.ceil(MAX_CANVAS_IMAGE_BYTES / 3) * 4) {
        throw new SvgStoreError('单张参考图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
      }
      const content = Buffer.from(data, 'base64');
      if (!content.length || content.toString('base64') !== data) {
        bundleError('画布包图片不是有效的 Base64。');
      }
      images.set(name, content);
      imageNames.add(name.toLowerCase());
    }
    const plugins: Record<string, PluginBundle> = {};
    for (const [id, raw] of Object.entries(pluginSources)) {
      const payload = asRecord(raw);
      const manifest = pluginManifest(payload?.manifest);
      if (manifest.id !== id) bundleError('插件索引 ID 与清单不匹配。');
      plugins[id] = pluginBundle(manifest, payload?.files);
    }
    const videos = new Map<string, Buffer>();
    const videoNames = new Set<string>();
    for (const [name, raw] of Object.entries(videoSources ?? {})) {
      const payload = asRecord(raw);
      const data = payload?.dataBase64;
      const mimeType = videoMimeForExt(path.extname(name));
      if (
        !SAFE_VIDEO_NAME_PATTERN.test(name) ||
        videoNames.has(name.toLowerCase()) ||
        payload?.mimeType !== mimeType ||
        typeof data !== 'string'
      ) {
        bundleError('画布包视频名称、类型或数据无效。');
      }
      const bytes = Buffer.from(data, 'base64');
      if (!bytes.length || bytes.toString('base64') !== data)
        bundleError('画布包视频不是有效的 Base64。');
      this.validateCanvasVideoAsset(name, bytes, mimeType);
      videos.set(name, bytes);
      videoNames.add(name.toLowerCase());
    }
    const document = this.normalizeDocument(
      {
        ...original,
        // Early V1 exports included video card metadata without its bytes.
        ...(!videoSources && !localVideos
          ? {
              items: originalItems.map((raw) => {
                const item = asRecord(raw);
                return item?.type === 'video' && item.videoPath
                  ? {
                      ...item,
                      videoPath: '',
                      status: 'stopped',
                      assetHash: undefined,
                      posterPath:
                        typeof item.posterPath === 'string' && hasOwn(imageSources, item.posterPath)
                          ? item.posterPath
                          : undefined,
                      generation: undefined,
                    }
                  : raw;
              }),
            }
          : {}),
        pluginVersions: Object.fromEntries(
          Object.entries(plugins).map(([id, bundle]) => [id, pluginBundleHash(bundle)])
        ),
        id: canvasId,
        nodes,
        title: bundle.title,
        revision: 1,
        updatedAt: new Date().toISOString(),
      },
      canvasId,
      false
    );
    if (
      document.nodes.length !== nodes.length ||
      (document.items?.length ?? 0) !== originalItems.length ||
      (document.groups?.length ?? 0) !== originalGroups.length
    ) {
      bundleError('画布包包含无效或重复的画布对象。');
    }
    const suppliedVideos = localVideos ?? videos;
    this.validateBundleReferences(document, imageSources, plugins, new Set(suppliedVideos.keys()));
    const importedNodeIds = new Set(document.nodes.map((node) => node.id));
    for (const node of document.nodes) {
      if (!node.assembly) continue;
      validateAssemblyConfig(node.assembly, importedNodeIds, node.id);
      assertNoAssemblyCycle(document.nodes, node.id, node.assembly);
    }
    for (const raw of originalItems) {
      const item = asRecord(raw);
      if (item?.type !== 'sandbox') continue;
      const spec = asRecord(item.spec);
      if (!spec) bundleError('画布包舞台设置无效。');
      const normalized = normalizeSandboxSpec(spec);
      if (
        (spec.pluginId !== undefined && !normalized.pluginId) ||
        (spec.pluginEntry !== undefined && !validatePluginRelPath(spec.pluginEntry)) ||
        (spec.pluginState !== undefined && !normalized.pluginState)
      ) {
        bundleError('画布包舞台插件引用或状态无效。');
      }
    }
    this.assertStorageShape();
    await this.assertIgnored();
    const root = this.canvasRootAbsolute(true)!;
    const target = path.join(root, canvasId);
    fs.mkdirSync(target);
    try {
      if (svgs.size) {
        const folder = this.ensureDir(path.join(target, 'svgs'));
        for (const node of document.nodes) {
          this.atomicWrite(folder, node.id + '.svg', Buffer.from(svgs.get(node.id.toLowerCase())!));
        }
      }
      if (images.size) {
        const folder = this.ensureDir(path.join(target, 'images'));
        for (const [name, bytes] of images) this.atomicWrite(folder, name, bytes);
      }
      if (suppliedVideos.size) {
        const folder = this.ensureDir(path.join(target, 'videos'));
        for (const [name, video] of suppliedVideos) {
          const bytes = typeof video === 'string' ? fs.readFileSync(video) : video;
          this.validateCanvasVideoAsset(name, bytes, videoMimeForExt(path.extname(name)));
          this.atomicWrite(folder, name, bytes);
        }
      }
      if (Object.keys(plugins).length) {
        const folder = this.ensureDir(path.join(target, 'plugins'));
        for (const plugin of Object.values(plugins)) this.writePluginBundle(folder, plugin);
      }
      const refreshed = this.normalizeDocument(document, canvasId, true);
      this.writeDocument(refreshed);
      return refreshed;
    } catch (error) {
      fs.rmSync(target, { recursive: true, force: true });
      throw error;
    }
  }

  async save(
    canvasId: string,
    input: {
      title?: string;
      revision: number;
      camera?: SvgCanvasCamera;
      nodes: Array<Partial<SvgArtboardNode>>;
      items?: unknown;
      groups?: unknown;
      edges?: SvgCanvasEdge[];
      zOrder?: unknown;
      guides?: unknown;
    }
  ): Promise<SvgCanvasDocument> {
    return this.withCanvasLock(canvasId, () => {
      const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
      const current = this.readDocument(canonicalCanvasId, false);
      if (typeof input.revision !== 'number' || input.revision !== current.revision) {
        throw new SvgStoreError('画布版本已变化，请刷新后再保存。', 409, 'REVISION_CONFLICT');
      }
      if (!Array.isArray(input.nodes)) {
        throw new SvgStoreError('画布节点列表无效。', 400, 'INVALID_DOCUMENT');
      }
      if (input.nodes.length > MAX_SVG_CANVAS_NODES) {
        throw new SvgStoreError(
          `单张画布最多包含 ${MAX_SVG_CANVAS_NODES} 个 SVG 画板。`,
          400,
          'STORAGE_LIMIT'
        );
      }

      const existingById = new Map(current.nodes.map((node) => [node.id, node]));
      const seen = new Set<string>();
      const rawNodeLockById = new Map<string, unknown>();
      const restoredAssemblyIds: string[] = [];
      const specChangedNodeIds: string[] = [];
      const nextNodes: SvgArtboardNode[] = [];
      for (const candidate of input.nodes) {
        if (!candidate || typeof candidate !== 'object') {
          throw new SvgStoreError('画板数据无效。', 400, 'INVALID_DOCUMENT');
        }
        if (typeof candidate.id !== 'string' || !UUID_PATTERN.test(candidate.id)) {
          throw new SvgStoreError('画板标识无效。', 400, 'INVALID_DOCUMENT');
        }
        const nodeId = candidate.id.toLowerCase();
        if (seen.has(nodeId)) {
          throw new SvgStoreError('画板标识重复。', 400, 'INVALID_DOCUMENT');
        }
        seen.add(nodeId);
        rawNodeLockById.set(nodeId, candidate.locked);
        const prior = existingById.get(nodeId);
        const rawSvgPath = normalizePosixRelative(candidate.svgPath || prior?.svgPath || '');
        const expectedSvgPath = this.svgRelativePath(canonicalCanvasId, nodeId);
        if (rawSvgPath.toLowerCase() !== expectedSvgPath.toLowerCase()) {
          throw new SvgStoreError('画板 SVG 文件路径不受信任。', 400, 'UNSAFE_PATH');
        }
        const svgPath = expectedSvgPath;
        const fullSvg = this.safeFile(svgPath);
        const sourceAssetPath =
          candidate.sourceAssetPath !== undefined
            ? this.validateAssetSvgRelative(candidate.sourceAssetPath)
            : prior?.sourceAssetPath;
        const deliveredAssetPath =
          candidate.deliveredAssetPath !== undefined
            ? this.validateAssetSvgRelative(candidate.deliveredAssetPath)
            : prior?.deliveredAssetPath;
        const assembly =
          candidate.assembly !== undefined
            ? validateAssemblyConfig(candidate.assembly, undefined, nodeId)
            : prior?.assembly;
        if (
          prior &&
          candidate.assembly !== undefined &&
          JSON.stringify(assembly ?? null) !== JSON.stringify(prior.assembly ?? null)
        ) {
          throw new SvgStoreError(
            '组合装配配置变更需通过组合接口保存，避免文档与生成的 SVG 失步。',
            409,
            'ASSEMBLY_EDIT_REQUIRED',
            { nodeId }
          );
        }
        if (!prior && assembly !== undefined) {
          restoredAssemblyIds.push(nodeId);
        }
        const declared =
          candidate.spec !== undefined
            ? this.declaredSpec(validateSvgAssetSpec(candidate.spec), assembly)
            : this.declaredSpec(prior?.spec, assembly);
        const structure = this.inspectFile(fullSvg);
        const hasTracks = (declared ?? structure.inlineSpec)?.timeline?.tracks?.length;
        const info = applySvgSpec(
          structure,
          declared,
          assembly?.parts.length,
          hasTracks ? fs.readFileSync(fullSvg, 'utf8') : undefined
        );
        const { spec: effectiveSpec, capabilities } = info;
        if (prior && JSON.stringify(effectiveSpec ?? null) !== JSON.stringify(prior.spec ?? null)) {
          specChangedNodeIds.push(nodeId);
        }

        const rawGroupId = candidate.groupId !== undefined ? candidate.groupId : prior?.groupId;
        const groupId =
          typeof rawGroupId === 'string' && ITEM_ID_PATTERN.test(rawGroupId.trim())
            ? rawGroupId.trim()
            : undefined;
        const coverTimeMs =
          candidate.coverTimeMs === undefined ? prior?.coverTimeMs : candidate.coverTimeMs;
        if (coverTimeMs != null && (!Number.isFinite(coverTimeMs) || coverTimeMs < 0)) {
          throw new SvgStoreError('封面时间无效。', 400, 'INVALID_DOCUMENT');
        }
        const baseFrozenHash =
          candidate.baseFrozenHash === undefined ? prior?.baseFrozenHash : candidate.baseFrozenHash;
        if (
          baseFrozenHash != null &&
          (typeof baseFrozenHash !== 'string' || !/^[0-9a-f]{64}$/.test(baseFrozenHash))
        )
          throw new SvgStoreError('底稿冻结标记必须为 SHA-256 或 null。', 400, 'INVALID_DOCUMENT');

        nextNodes.push({
          id: nodeId,
          type: 'svg',
          title: sanitizeSvgTitle(candidate.title ?? prior?.title, '未命名 SVG'),
          x: finiteInRange(candidate.x ?? prior?.x ?? 0, MIN_COORD, MAX_COORD, '画板 X 坐标'),
          y: finiteInRange(candidate.y ?? prior?.y ?? 0, MIN_COORD, MAX_COORD, '画板 Y 坐标'),
          width: finiteInRange(
            candidate.width ?? prior?.width ?? info.displayWidth,
            MIN_SIZE,
            MAX_SIZE,
            '画板宽度'
          ),
          height: finiteInRange(
            candidate.height ?? prior?.height ?? info.displayHeight,
            MIN_SIZE,
            MAX_SIZE,
            '画板高度'
          ),
          svgPath,
          ...(sourceAssetPath ? { sourceAssetPath } : {}),
          ...(deliveredAssetPath ? { deliveredAssetPath } : {}),
          viewBox: info.viewBox,
          byteSize: info.byteSize,
          contentHash: info.contentHash,
          ...(prior && prior.contentHash === info.contentHash
            ? artboardReservationFields(prior)
            : {}),
          ...(prior?.agentId ? { agentId: prior.agentId } : {}),
          assetKind:
            prior?.assetKind ?? SVG_ASSET_KINDS.find((kind) => kind === candidate.assetKind),
          ...(prior?.tags ? { tags: prior.tags } : {}),
          ...(baseFrozenHash !== undefined ? { baseFrozenHash } : {}),
          ...(prior?.lastActivity ? { lastActivity: prior.lastActivity } : {}),
          ...(prior &&
          prior.contentHash === info.contentHash &&
          (prior.repairTask ||
            JSON.stringify(prior.spec ?? null) === JSON.stringify(effectiveSpec ?? null))
            ? { workStatus: prior.workStatus, repairTask: prior.repairTask }
            : {}),
          ...(coverTimeMs != null ? { coverTimeMs } : {}),
          layers: info.layers,
          capabilities,
          qa: info.qa,
          ...(effectiveSpec ? { spec: effectiveSpec } : {}),
          ...(assembly ? { assembly } : {}),
          ...(groupId ? { groupId } : {}),
          ...optionalLocked(candidate.locked === undefined ? prior?.locked : candidate.locked),
        });
      }

      const nextGroups =
        input.groups !== undefined ? normalizeCanvasGroups(input.groups) : (current.groups ?? []);
      const validGroupIds = new Set(nextGroups.map((g) => g.id));
      for (const node of nextNodes) {
        if (node.groupId && !validGroupIds.has(node.groupId)) {
          delete node.groupId;
        }
      }
      const nextItems =
        input.items !== undefined
          ? this.normalizeLayoutItems(current, input.items, validGroupIds)
          : normalizeCanvasItems(current.items ?? [], validGroupIds);
      for (const nextNode of nextNodes) {
        if (nextNode.workStatus === 'review' && isArtboardReviewApproved(nextNode, nextItems)) {
          delete nextNode.workStatus;
        }
      }

      // Validate ALL locks & assembly references against the FINAL normalized document (after group pruning).
      for (const nextNode of nextNodes) {
        const prior = existingById.get(nextNode.id);
        if (prior?.locked === true && rawNodeLockById.get(nextNode.id) !== false) {
          if (hasLockedNodeMutation(prior, nextNode)) {
            throw new SvgStoreError('画板已锁定，请先解锁再修改。', 409, 'ARTBOARD_LOCKED', {
              nodeId: prior.id,
            });
          }
        }
      }

      for (const prior of current.nodes) {
        if (seen.has(prior.id)) continue;
        if (prior.locked === true) {
          throw new SvgStoreError('画板已锁定，无法删除。', 409, 'ARTBOARD_LOCKED', {
            nodeId: prior.id,
          });
        }
        const dependents = nextNodes.filter((entry) =>
          entry.assembly?.parts.some((part) => part.sourceNodeId === prior.id)
        );
        if (dependents.length > 0) {
          throw new SvgStoreError('请先移除组合画板对该部件的引用。', 409, 'ARTBOARD_IN_USE', {
            nodeId: prior.id,
            dependentNodeIds: dependents.map((entry) => entry.id),
          });
        }
      }

      const rawLockById = new Map<string, unknown>();
      if (Array.isArray(input.items)) {
        const seenItemIds = new Set<string>();
        for (const rawEntry of input.items) {
          const rec = asRecord(rawEntry);
          const rawId = typeof rec?.id === 'string' ? rec.id.trim() : '';
          if (!rawId) continue;
          if (seenItemIds.has(rawId)) {
            throw new SvgStoreError('画布对象标识重复。', 400, 'INVALID_DOCUMENT');
          }
          seenItemIds.add(rawId);
          rawLockById.set(rawId, rec?.locked);
        }
      }
      const nextItemsById = new Map(nextItems.map((it) => [it.id, it]));
      for (const priorItem of current.items ?? []) {
        const nextItem = nextItemsById.get(priorItem.id);
        if (nextItem) reconcileStampReview(priorItem, nextItem);
        if (priorItem.locked !== true) continue;
        if (!nextItem) {
          throw new SvgStoreError('画布对象已锁定，无法删除。', 409, 'ITEM_LOCKED', {
            itemId: priorItem.id,
          });
        }
        const rawLocked = input.items !== undefined ? rawLockById.get(priorItem.id) : undefined;
        if (rawLocked === undefined) {
          nextItem.locked = true;
        }
        if (rawLocked !== false && hasLockedItemMutation(priorItem, nextItem)) {
          throw new SvgStoreError('画布对象已锁定，请先解锁再修改。', 409, 'ITEM_LOCKED', {
            itemId: priorItem.id,
          });
        }
      }

      const fileChanges = new Map<string, string>();
      if (restoredAssemblyIds.length > 0) {
        const restoredSet = new Set(restoredAssemblyIds);
        const byId = new Map(nextNodes.map((n, idx) => [n.id, idx]));
        for (const restoredId of restoredAssemblyIds) {
          const node = nextNodes[byId.get(restoredId)!];
          validateAssemblyConfig(node.assembly, new Set(nextNodes.map((n) => n.id)), restoredId);
          assertNoAssemblyCycle(nextNodes, restoredId, node.assembly!);
        }
        // Recompute restored assemblies bottom-up so nested restored assemblies rebuild in DAG order.
        const visited = new Set<string>();
        const visitRestored = (id: string) => {
          if (visited.has(id) || !restoredSet.has(id)) return;
          visited.add(id);
          const idx = byId.get(id)!;
          const node = nextNodes[idx];
          for (const part of node.assembly?.parts ?? []) {
            if (restoredSet.has(part.sourceNodeId)) visitRestored(part.sourceNodeId);
          }
          nextNodes[idx] = this.recomputeAssemblyNode(nextNodes, nextNodes[idx], fileChanges);
        };
        for (const id of restoredAssemblyIds) visitRestored(id);
      }
      const propagationSeeds = [...new Set([...restoredAssemblyIds, ...specChangedNodeIds])];
      if (propagationSeeds.length > 0) {
        this.propagateDependentAssemblies(nextNodes, propagationSeeds, fileChanges);
      }

      const edgesInput = input.edges === undefined ? current.edges : input.edges;
      const edges = normalizeEdges(edgesInput, nextNodes, nextItems, nextGroups);
      const zOrderInput = input.zOrder === undefined ? current.zOrder : input.zOrder;
      const zOrder = normalizeZOrder(zOrderInput, nextNodes, nextItems);
      const guides = normalizeCanvasGuides(input.guides ?? current.guides);
      const updated: SvgCanvasDocument = {
        schema: SVG_CANVAS_SCHEMA,
        id: canonicalCanvasId,
        title:
          input.title !== undefined ? sanitizeSvgTitle(input.title, current.title) : current.title,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        camera: input.camera ? normalizeCamera(input.camera) : current.camera,
        nodes: nextNodes,
        ...(current.tutorialReferencesRestored ? { tutorialReferencesRestored: true } : {}),
        ...(current.pluginVersions ? { pluginVersions: current.pluginVersions } : {}),
        ...(nextItems.length > 0 ? { items: nextItems } : {}),
        ...(nextGroups.length > 0 ? { groups: nextGroups } : {}),
        ...(edgesInput !== undefined ? { edges } : {}),
        ...(zOrder && zOrder.length > 0 ? { zOrder } : {}),
        ...(guides.length > 0 ? { guides } : {}),
      };
      this.writeLayoutWithStagePlugins(current, updated, () => {
        if (fileChanges.size > 0) this.writeDocumentWithFiles(updated, fileChanges);
        else this.writeDocument(updated);
      });
      return updated;
    });
  }

  async deleteCanvas(canvasId: string): Promise<void> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布 ID');
    return this.withCanvasLock(canonicalCanvasId, () => {
      const folder = this.canvasRootAbsolute(false);
      if (!folder) return;
      const targetJson = path.join(folder, `${canonicalCanvasId}.json`);
      if (fs.existsSync(targetJson) && !fs.lstatSync(targetJson).isSymbolicLink()) {
        const real = fs.realpathSync(targetJson);
        if (inside(this.root, real)) {
          fs.unlinkSync(real);
          invalidateFileCaches(real);
        }
      }
      const assetsDir = path.join(folder, canonicalCanvasId);
      if (fs.existsSync(assetsDir) && !fs.lstatSync(assetsDir).isSymbolicLink()) {
        const realAssets = fs.realpathSync(assetsDir);
        if (inside(this.root, realAssets)) {
          fs.rmSync(realAssets, { recursive: true, force: true });
        }
      }
    });
  }

  /**
   * Atomically patch an existing canvas under its canvas lock while preserving
   * its canvas ID, title, camera, and unrelated user edits.
   */
  async patchCanvasInPlace(
    canvasId: string,
    options: {
      shouldApply: (current: SvgCanvasDocument) => boolean;
      images?: ReadonlyMap<string, Buffer>;
      patch: (
        current: SvgCanvasDocument,
        matchesSvgContent: (node: SvgArtboardNode, hash: string) => boolean
      ) => {
        tutorialReferencesRestored?: true;
        nodes: SvgArtboardNode[];
        items?: SvgCanvasItem[];
        removedSvgNodeIds?: string[];
      };
    }
  ): Promise<{ canvas: SvgCanvasDocument; applied: boolean }> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    return this.withCanvasLock(canonicalCanvasId, () => {
      const current = this.readDocument(canonicalCanvasId, false);
      if (!options.shouldApply(current)) {
        return { canvas: current, applied: false };
      }

      const patched = options.patch(current, (node, hash) => {
        if (node.contentHash !== hash) return false;
        try {
          this.readVerifiedSvg(node.svgPath, hash, node.byteSize);
          return true;
        } catch {
          // An unverifiable SVG may contain user edits. Keep its board and file together.
          return false;
        }
      });
      const requestedRemoved = new Set(
        (patched.removedSvgNodeIds ?? []).map((id) => id.toLowerCase())
      );
      const survivingIds = new Set(patched.nodes.map((node) => node.id.toLowerCase()));
      // Never remove a node that another surviving assembly still depends on.
      const protectedIds = new Set<string>();
      for (const node of patched.nodes) {
        for (const part of node.assembly?.parts ?? []) {
          if (requestedRemoved.has(part.sourceNodeId.toLowerCase())) {
            protectedIds.add(part.sourceNodeId.toLowerCase());
          }
        }
      }
      const nextNodes =
        protectedIds.size > 0
          ? [
              ...patched.nodes,
              ...current.nodes.filter(
                (node) =>
                  protectedIds.has(node.id.toLowerCase()) &&
                  !survivingIds.has(node.id.toLowerCase())
              ),
            ]
          : patched.nodes;
      const nextNodeIdSet = new Set(nextNodes.map((node) => node.id.toLowerCase()));
      const removedNodes = current.nodes.filter(
        (node) =>
          requestedRemoved.has(node.id.toLowerCase()) && !nextNodeIdSet.has(node.id.toLowerCase())
      );
      const removedNodeIdSet = new Set(removedNodes.map((node) => node.id.toLowerCase()));
      const removedFiles: string[] = [];
      for (const node of removedNodes) {
        const removedPath = path.join(this.root, node.svgPath);
        if (storedStat(removedPath)) {
          removedFiles.push(this.safeFile(node.svgPath));
        }
      }

      if (options.images && options.images.size > 0) {
        const canvasRoot = this.canvasRootAbsolute(true)!;
        const imagesDir = this.ensureDir(path.join(canvasRoot, canonicalCanvasId, 'images'));
        for (const [name, bytes] of options.images) {
          if (!SAFE_IMAGE_NAME_PATTERN.test(name) || !bytes.length) {
            bundleError('画布图片名称或内容无效。');
          }
          if (!storedStat(path.join(imagesDir, name))) this.atomicWrite(imagesDir, name, bytes);
        }
      }

      const rawItems = patched.items ?? current.items ?? [];
      const nextItems = rawItems.map((item) =>
        item.type === 'sandbox' &&
        item.spec.boundNodeIds?.some((id) => removedNodeIdSet.has(id.toLowerCase()))
          ? {
              ...item,
              spec: {
                ...item.spec,
                boundNodeIds: item.spec.boundNodeIds.filter(
                  (id) => !removedNodeIdSet.has(id.toLowerCase())
                ),
              },
            }
          : item
      );
      const nextGroups = current.groups ?? [];
      const filteredEdges = current.edges?.filter(
        (edge) =>
          !removedNodeIdSet.has(edge.fromId.toLowerCase()) &&
          !removedNodeIdSet.has(edge.toId.toLowerCase())
      );
      const edges =
        filteredEdges !== undefined
          ? normalizeEdges(filteredEdges, nextNodes, nextItems, nextGroups)
          : undefined;
      const zOrder = normalizeZOrder(current.zOrder, nextNodes, nextItems);

      const updated = this.normalizeDocument(
        {
          ...current,
          tutorialReferencesRestored:
            patched.tutorialReferencesRestored ?? current.tutorialReferencesRestored,
          revision: current.revision + 1,
          updatedAt: new Date().toISOString(),
          nodes: nextNodes,
          ...(nextItems.length > 0 ? { items: nextItems } : { items: undefined }),
          ...(edges !== undefined ? { edges } : {}),
          ...(zOrder && zOrder.length > 0 ? { zOrder } : { zOrder: undefined }),
        },
        canonicalCanvasId,
        true
      );
      this.writeDocument(updated);
      for (const file of removedFiles) {
        fs.rmSync(file, { force: true });
        invalidateFileCaches(file);
      }
      return { canvas: updated, applied: true };
    });
  }

  private async appendSvgArtboard(
    canvasId: string,
    options: ArtboardPlacement & {
      title: string;
      content: string;
      sourceAssetPath?: string;
      imported?: true;
      spec?: unknown;
      generationPending?: true;
      reviewId?: string;
      assetKind?: SvgAssetKind;
      tags?: unknown;
    }
  ): Promise<ArtboardWriteReceipt & { edge?: SvgCanvasEdge }> {
    const declared =
      options.spec !== undefined ? this.resolveExplicitSpec(options.spec) : undefined;
    const info = inspectSvgContent(options.content, declared);
    await options.preflight?.(options.content, info);
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const merge = mergeTargetRevision(
        current,
        options.expectedRevision,
        1,
        options.reviewId !== undefined
      );
      const branch =
        options.reviewId === undefined
          ? undefined
          : requireOpenReview(current, options.reviewId, 'branch');
      if (
        branch &&
        options.linkFrom &&
        options.linkFrom.fromId.toLowerCase() !== branch.target.id
      ) {
        throw new SvgStoreError('衍生连线必须从评审原画板出发。', 400, 'REVIEW_LINK_MISMATCH');
      }
      const linkFrom = branch
        ? {
            ...options.linkFrom,
            fromId: branch.target.id,
            label: options.linkFrom?.label ?? branchReviewLabel(branch.review.round),
          }
        : options.linkFrom;
      const assetKind = options.assetKind ?? branch?.target.assetKind;
      if (current.nodes.length >= MAX_SVG_CANVAS_NODES) {
        throw new SvgStoreError(
          `单张画布最多包含 ${MAX_SVG_CANVAS_NODES} 个 SVG 画板。`,
          400,
          'STORAGE_LIMIT'
        );
      }
      const { spec: effectiveSpec, capabilities } = info;
      const width = finiteInRange(
        options.width ?? info.displayWidth,
        MIN_SIZE,
        MAX_SIZE,
        '画板宽度'
      );
      const height = finiteInRange(
        options.height ?? info.displayHeight,
        MIN_SIZE,
        MAX_SIZE,
        '画板高度'
      );
      const groupId = options.groupId;
      if (groupId !== undefined && !ITEM_ID_PATTERN.test(groupId)) {
        throw new SvgStoreError('画板分组 ID 无效。', 400, 'INVALID_ID');
      }
      const groups = current.groups ?? [];
      const nextGroups =
        groupId && !groups.some((group) => group.id === groupId)
          ? normalizeCanvasGroups([...groups, { id: groupId, name: '分组 ' + (groups.length + 1) }])
          : groups;
      if (groupId && !nextGroups.some((group) => group.id === groupId)) {
        throw new SvgStoreError('画布分组数量已达上限。', 413, 'STORAGE_LIMIT');
      }
      const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
      const nodeId = randomUUID();
      const canvasRoot = this.canvasRootAbsolute(true)!;
      const svgsDir = this.ensureDir(path.join(canvasRoot, canonicalCanvasId, 'svgs'));

      const position = this.nextNodePosition(current.nodes, width, height, options.x, options.y);
      if (options.generationPending && options.x === undefined && options.y === undefined) {
        const viewport = this.readSelection(current)?.viewport;
        const inside = (point: { x: number; y: number }) =>
          viewport &&
          point.x >= viewport.x &&
          point.x + width <= viewport.x + viewport.width &&
          point.y >= viewport.y &&
          point.y + height <= viewport.y + viewport.height;
        const source = current.nodes.find((node) => node.id === linkFrom?.fromId.toLowerCase());
        if (source) {
          const gap = 56;
          const candidates = [
            { x: source.x + source.width + gap, y: source.y },
            { x: source.x, y: source.y + source.height + gap },
            { x: source.x - width - gap, y: source.y },
            { x: source.x, y: source.y - height - gap },
          ];
          const boxes = [
            ...current.nodes,
            ...(current.items ?? []).filter((item) => item.type !== 'frame'),
          ];
          const free = candidates.filter(
            ({ x, y }) =>
              x >= MIN_COORD &&
              x <= MAX_COORD &&
              y >= MIN_COORD &&
              y <= MAX_COORD &&
              !boxes.some(
                (box) =>
                  x < box.x + box.width &&
                  x + width > box.x &&
                  y < box.y + box.height &&
                  y + height > box.y
              )
          );
          const adjacent = free.find(inside) ?? free[0];
          if (adjacent) Object.assign(position, adjacent);
        } else if (!inside(position)) {
          const x = viewport
            ? viewport.x + (viewport.width - width) / 2
            : -current.camera.left / current.camera.scale - width / 2;
          const y = viewport
            ? viewport.y + (viewport.height - height) / 2
            : -current.camera.top / current.camera.scale - height / 2;
          position.x = Math.max(MIN_COORD, Math.min(MAX_COORD, Math.round(x)));
          position.y = Math.max(MIN_COORD, Math.min(MAX_COORD, Math.round(y)));
        }
      }
      const node: SvgArtboardNode = {
        id: nodeId,
        type: 'svg',
        title: sanitizeSvgTitle(options.title, '未命名 SVG'),
        x: position.x,
        y: position.y,
        width,
        height,
        ...(groupId ? { groupId } : {}),
        svgPath: this.svgRelativePath(canonicalCanvasId, nodeId),
        ...(options.sourceAssetPath ? { sourceAssetPath: options.sourceAssetPath } : {}),
        viewBox: info.viewBox,
        byteSize: info.byteSize,
        contentHash: info.contentHash,
        ...(options.generationPending ? { generationPending: true } : {}),
        ...(branch
          ? { pendingReviewId: branch.stamp.id, pendingReviewRound: branch.review.round }
          : {}),
        ...(assetKind ? { assetKind } : {}),
        ...(options.tags !== undefined || branch?.target.tags
          ? { tags: normalizeSvgTags(options.tags ?? branch?.target.tags) }
          : {}),
        layers: info.layers,
        capabilities,
        qa: info.qa,
        ...(effectiveSpec ? { spec: effectiveSpec } : {}),
      };

      const nextNodes = [...current.nodes, node];
      let nextEdges = current.edges;
      let createdEdge: SvgCanvasEdge | undefined;
      if (linkFrom) {
        const fromId = linkFrom.fromId;
        const [normalizedEdge] = normalizeEdges(
          [
            {
              id: randomUUID(),
              fromId,
              toId: nodeId,
              ...(linkFrom.fromSide ? { fromSide: linkFrom.fromSide } : {}),
              ...(linkFrom.toSide ? { toSide: linkFrom.toSide } : {}),
              ...(linkFrom.label ? { label: linkFrom.label } : {}),
            },
          ],
          nextNodes,
          current.items ?? [],
          nextGroups
        );
        if (!normalizedEdge) {
          throw new SvgStoreError('连线起点不存在。', 404, 'EDGE_ENDPOINT_NOT_FOUND');
        }
        createdEdge = normalizedEdge;
        nextEdges = normalizeEdges(
          [...(current.edges ?? []), createdEdge],
          nextNodes,
          current.items ?? [],
          nextGroups
        );
      }

      const updated: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: nextNodes,
        ...(nextGroups.length ? { groups: nextGroups } : {}),
        ...(nextEdges !== undefined ? { edges: nextEdges } : {}),
      };
      if (options.imported)
        stampArtboardActivity(node, updated, {
          kind: 'import',
          label: '已导入 SVG',
          status: 'done',
        });
      const agentId = activityText(options.agentId, 80);
      if (agentId) node.agentId = agentId;
      this.writeDocumentWithFiles(
        updated,
        new Map([[path.join(svgsDir, nodeId + '.svg'), options.content]])
      );
      return { document: updated, node, ...merge, ...(createdEdge ? { edge: createdEdge } : {}) };
    });
  }

  async createSvgArtboard(
    canvasId: string,
    options: ArtboardPlacement & {
      title?: string;
      content?: string;
      spec?: unknown;
      generationPending?: true;
      reviewId?: string;
      assetKind?: SvgAssetKind;
      tags?: unknown;
    } = {}
  ): Promise<ArtboardWriteReceipt & { edge?: SvgCanvasEdge }> {
    if (options.reviewId !== undefined && !options.generationPending) {
      throw new SvgStoreError('评审衍生稿须先创建生成占位。', 400, 'INVALID_ARGS');
    }
    if (options.assetKind !== undefined && !SVG_ASSET_KINDS.includes(options.assetKind)) {
      throw new SvgStoreError('SVG 资产品类无效。', 400, 'INVALID_ARGS');
    }
    if (
      options.generationPending &&
      (options.content !== undefined ||
        options.spec !== undefined ||
        (options.x === undefined) !== (options.y === undefined))
    ) {
      throw new SvgStoreError(
        '生成占位不可携带 SVG 或规范，坐标需同时提供 X 和 Y。',
        400,
        'INVALID_ARGS'
      );
    }
    const content =
      options.content !== undefined
        ? options.content
        : createBlankSvgContent(options.width ?? 256, options.height ?? 256);
    const title = sanitizeSvgTitle(
      options.title,
      options.generationPending ? '待生成 SVG' : '新建 SVG'
    );
    return this.appendSvgArtboard(canvasId, {
      ...options,
      title,
      content,
    });
  }

  async importSvgContent(
    canvasId: string,
    options: ArtboardPlacement & {
      filename?: string;
      title?: string;
      assetKind?: SvgAssetKind;
      tags?: unknown;
      content: string;
      spec?: unknown;
    }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode; edge?: SvgCanvasEdge }> {
    const title = sanitizeSvgTitle(
      options.title || (options.filename ? stripExtension(options.filename) : undefined),
      '导入的 SVG'
    );
    return this.appendSvgArtboard(canvasId, {
      ...options,
      title,
      content: options.content,
      imported: true,
    });
  }

  readProjectSvgForImport(assetPath: string, spec?: unknown) {
    if (this.mode !== 'project') {
      throw new SvgStoreError(
        '当前未绑定游戏项目，无法从项目 assets/ 导入 SVG。',
        400,
        'NO_PROJECT'
      );
    }
    const normalized = this.validateAssetSvgRelative(assetPath);
    const full = this.safeFile(normalized);
    const stat = fs.statSync(full);
    if (stat.size > MAX_SVG_BYTES) {
      throw new SvgStoreError('SVG 文件超过 5 MiB 限制。', 413, 'STORAGE_LIMIT');
    }
    const content = fs.readFileSync(full, 'utf8');
    const companionSpec = spec === undefined ? this.readCompanionSpec(normalized) : undefined;
    return { normalized, content, spec: spec !== undefined ? spec : companionSpec };
  }

  async importProjectSvg(
    canvasId: string,
    options: ArtboardPlacement & {
      assetPath: string;
      title?: string;
      x?: number;
      y?: number;
      spec?: unknown;
    }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode; edge?: SvgCanvasEdge }> {
    const { normalized, content, spec } = this.readProjectSvgForImport(
      options.assetPath,
      options.spec
    );
    const title = sanitizeSvgTitle(
      options.title || stripExtension(path.posix.basename(normalized)),
      '导入的 SVG'
    );
    return this.appendSvgArtboard(canvasId, {
      ...options,
      title,
      content,
      sourceAssetPath: normalized,
      imported: true,
      spec,
    });
  }

  async updateArtboardSvg(
    canvasId: string,
    nodeId: string,
    options: UpdateArtboardOptions
  ): Promise<ArtboardWriteReceipt> {
    if (
      (options.freezeBase !== undefined && typeof options.freezeBase !== 'boolean') ||
      (options.allowFrozenBaseOverwrite !== undefined &&
        typeof options.allowFrozenBaseOverwrite !== 'boolean') ||
      (options.baseFrozenHash != null &&
        (typeof options.baseFrozenHash !== 'string' ||
          !/^[0-9a-f]{64}$/.test(options.baseFrozenHash))) ||
      (options.baseFrozenHash !== undefined && options.freezeBase !== undefined) ||
      (options.coverTimeMs != null &&
        (!Number.isFinite(options.coverTimeMs) || options.coverTimeMs < 0))
    ) {
      throw new SvgStoreError('底稿冻结参数或封面时间无效。', 400, 'INVALID_ARGS');
    }
    const repair = options.repair;
    if (
      repair &&
      (options.generation ||
        options.force ||
        options.locked !== undefined ||
        (repair.phase === 'complete'
          ? options.content === undefined
          : options.content !== undefined ||
            options.spec !== undefined ||
            options.title !== undefined) ||
        (repair.phase === 'begin'
          ? !/^[0-9a-f]{64}$/.test(repair.baseContentHash ?? '') || repair.taskId !== undefined
          : !UUID_PATTERN.test(repair.taskId ?? '') ||
            (repair.baseContentHash !== undefined &&
              (repair.phase !== 'complete' || !/^[0-9a-f]{64}$/.test(repair.baseContentHash)))) ||
        ((repair.summary !== undefined || repair.reviewId !== undefined) &&
          repair.phase !== 'begin' &&
          repair.phase !== 'complete'))
    ) {
      throw new SvgStoreError(
        '开始返修需原内容哈希，结束返修需任务 ID，完成时另需 SVG。返修不支持强制或解锁。',
        400,
        'INVALID_ARGS'
      );
    }
    if (
      options.generation &&
      (options.force ||
        options.locked !== undefined ||
        (options.generation === 'complete'
          ? options.content === undefined
          : options.content !== undefined ||
            options.spec !== undefined ||
            options.title !== undefined))
    ) {
      throw new SvgStoreError(
        '完成占位需要 SVG，取消占位只清除生成状态。两者均不可强制或解锁。',
        400,
        'INVALID_ARGS'
      );
    }
    if (
      (options.reviewId !== undefined || options.summary !== undefined) &&
      options.generation !== 'complete' &&
      (options.repair ||
        options.generation ||
        options.reviewId === undefined ||
        options.spec == null ||
        options.content !== undefined)
    ) {
      throw new SvgStoreError(
        '提交评审需完成生成占位，或在原画板提交 Spec 并省略 SVG 内容。',
        400,
        'INVALID_ARGS'
      );
    }
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    let nextOptions = options;
    if (options.preflight) {
      const { snapshot, svgText, info } = await this.withDocumentSnapshot(
        canonicalCanvasId,
        (snapshot) => {
          const prior = snapshot.nodes.find((item) => item.id === canonicalNodeId);
          if (!prior) {
            checkRevision(snapshot, options.expectedRevision);
            throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
          }
          mergeTargetRevision(
            snapshot,
            options.expectedRevision,
            prior.mutationRevision,
            Boolean(
              options.reviewId ||
                repair?.reviewId ||
                prior.pendingReviewId ||
                prior.repairTask?.reviewId
            )
          );
          assertEditable(prior, options);
          assertGenerationPending(prior, options.generation);
          assertRepairTarget(prior, repair);
          assertBaseWrite(prior, options);
          const svgText =
            options.content ??
            this.readVerifiedSvg(prior.svgPath, prior.contentHash, prior.byteSize).content.toString(
              'utf8'
            );
          const declared =
            options.spec === null
              ? undefined
              : options.spec !== undefined &&
                  (!options.companionSpec || prior.spec?.source !== 'explicit')
                ? this.resolveExplicitSpec(options.spec)
                : this.declaredSpec(prior.spec, prior.assembly);
          const info = applySvgSpec(
            inspectSvgStructure(svgText),
            declared,
            prior.assembly?.parts.length,
            svgText
          );
          return { snapshot, svgText, info };
        }
      );
      await options.preflight(svgText, info);
      nextOptions = {
        ...options,
        preflight: undefined,
        expectedRevision:
          options.expectedRevision ??
          (repair || (options.reviewId !== undefined && !options.generation)
            ? undefined
            : snapshot.revision),
      };
    }
    return this.withCanvasLock(canonicalCanvasId, () =>
      this.updateArtboard(canonicalCanvasId, canonicalNodeId, nextOptions)
    );
  }

  async patchArtboardLayer(
    canvasId: string,
    nodeId: string,
    options: MicroEditOptions &
      SvgLayerPatch & { layerId: string; summary?: string; geometry?: boolean }
  ) {
    return this.withMicroEdit(
      canvasId,
      nodeId,
      options,
      async (document, node, previous, commit) => {
        const { content, replacesRoot } = patchSvgLayerWithTarget(
          previous,
          options.layerId,
          options
        );
        if (replacesRoot) {
          assertBaseWrite(node, { content });
          throw new SvgStoreError(
            '替换根 SVG 属于整板更新，请使用画板更新或返修流程。',
            409,
            'ROOT_REPLACE_REQUIRES_UPDATE',
            { nodeId: node.id, base_content_hash: node.contentHash }
          );
        }
        const layerLabel =
          options.label ||
          node.layers?.find(
            ({ id, scopedId }) => scopedId === options.layerId || id === options.layerId
          )?.label;
        const label =
          activityText(options.summary, 80) ??
          (activityText(layerLabel || options.layerId, 120) ?? '图层') + ' · 已更新图层';
        const geometry = options.geometry
          ? inspectSvgGeometryAnchors(content, { layerIds: [options.layerId], neighbors: true })
          : undefined;
        return { ...(await commit(content, label)), ...(geometry ? { geometry } : {}) };
      }
    );
  }

  async commitBoardWriteback(
    canvasId: string,
    stageId: string,
    nodeId: string,
    expected: Record<string, unknown>,
    raw: unknown
  ) {
    const version = parseBoardVersion(expected);
    const { expectedPluginId, expectedBundleVersion } = expected;
    if (
      !validatePluginId(expectedPluginId) ||
      (expectedBundleVersion !== undefined &&
        (typeof expectedBundleVersion !== 'string' ||
          !/^[a-f0-9]{12}$/.test(expectedBundleVersion)))
    ) {
      throw new SvgStoreError('插件身份参数无效。', 400, 'INVALID_BOARD_WRITEBACK');
    }
    const change = parseBoardWriteback(raw);
    const id = normalizeUuid(canvasId, '画布标识');
    const target = normalizeUuid(nodeId, '画板标识');
    return this.withCanvasLock(id, () => {
      const document = this.readDocument(id, false);
      const stage = document.items?.find((item) => item.id === stageId);
      const node = document.nodes.find((entry) => entry.id === target);
      if (
        stage?.type !== 'sandbox' ||
        stage.spec.sceneType !== 'plugin-iframe' ||
        stage.spec.pluginId !== expectedPluginId ||
        Object.getOwnPropertyDescriptor(document.pluginVersions ?? {}, expectedPluginId)?.value !==
          expectedBundleVersion ||
        !node ||
        !resolveStageBoundNodeIds(document, stage.spec).has(target)
      ) {
        throw new SvgStoreError(
          '验收台插件版本或画板绑定已变更，请重新读取并确认。',
          409,
          'BOARD_WRITEBACK_FORBIDDEN'
        );
      }
      if (!matchesBoardVersion(node, version)) {
        throw new SvgStoreError('画板已更新，请重新读取并确认。', 409, 'ARTBOARD_CONTENT_CHANGED');
      }
      assertEditable(node, {});
      if (node.generationPending || node.repairTask) {
        throw new SvgStoreError('请等待画板当前任务结束。', 409, 'ARTBOARD_BUSY');
      }
      if (change.type === 'maker:patch-board-meta') {
        return this.updateArtboard(id, target, {
          tags: change.patch.tags,
          assetKind: change.patch.assetKind,
          spec: patchBoardControlDefaults(node.spec, change.patch.controlDefaults),
        });
      }
      if (node.assembly) {
        throw new SvgStoreError('请在可编辑的源画板上更新锚点。', 409, 'ARTBOARD_BUSY');
      }
      const original = this.readVerifiedSvg(
        node.svgPath,
        node.contentHash,
        node.byteSize
      ).content.toString('utf8');
      return this.updateArtboard(
        id,
        target,
        { content: batchSetBoardAnchors(original, change.anchors) },
        {
          path: path.join(
            this.ensureDir(path.join(this.canvasRootAbsolute(true)!, id, 'undo')),
            target + '.svg'
          ),
          recordPath: path.join(this.canvasRootAbsolute(true)!, id, 'undo', target + '.json'),
          content: original,
          label: '已更新画板锚点',
        }
      );
    });
  }

  async setArtboardAnchors(
    canvasId: string,
    nodeId: string,
    raw: unknown,
    options: MicroEditOptions
  ) {
    const change = parseBoardWriteback({ type: 'maker:commit-board-anchors', anchors: raw });
    if (change.type !== 'maker:commit-board-anchors') throw new Error('Unexpected anchor edit');
    return this.withMicroEdit(
      canvasId,
      nodeId,
      options,
      async (_document, node, beforeXml, commit) => {
        const afterXml = batchSetBoardAnchors(beforeXml, change.anchors);
        const result = await commit(afterXml, '已更新画板锚点');
        return { ...result, beforeXml, afterXml, beforeSpec: node.spec };
      }
    );
  }

  async setArtboardPivots(canvasId: string, nodeId: string, request: SetPivotsRequest) {
    return this.withMicroEdit(
      canvasId,
      nodeId,
      request,
      async (_document, _node, previous, commit) => {
        const { svg, changes } = batchSetSvgPivots(previous, request.edits);
        return { ...(await commit(svg, '已更新图层枢轴')), changes };
      }
    );
  }

  async reparentArtboardLayer(canvasId: string, nodeId: string, request: ReparentLayerRequest) {
    return this.withMicroEdit(
      canvasId,
      nodeId,
      request,
      async (document, node, previous, commit) => {
        const { svg, ...result } = reparentSvgLayer(previous, request, node.spec);
        const committed = result.dryRun
          ? { document, node, baseFrozenDrift: hasFrozenBaseDrift(node) }
          : await commit(svg, '已调整图层父级');
        return {
          ...result,
          ...committed,
          revision: committed.document.revision,
          contentHash: committed.node.contentHash,
        };
      }
    );
  }

  async undoArtboardMicroEdit(canvasId: string, nodeId: string, options: MicroEditOptions = {}) {
    return this.withMicroEdit(
      canvasId,
      nodeId,
      options,
      async (document, node, _previous, commit) => {
        const prefix = [this.canvasRootRelative, document.id, 'undo', node.id]
          .filter(Boolean)
          .join('/');
        const recordFile = this.safeFile(prefix + '.json');
        const conflict = () =>
          new SvgStoreError('撤销记录或当前画板基线不一致。', 409, 'MICRO_EDIT_UNDO_CONFLICT');
        let record: Record<string, unknown> | undefined;
        try {
          if (fs.statSync(recordFile).size <= SVG_CANVAS_JSON_LIMIT) {
            record = asRecord(JSON.parse(fs.readFileSync(recordFile, 'utf8')));
          }
        } catch {
          throw conflict();
        }
        if (
          record?.nodeId !== node.id ||
          !Number.isSafeInteger(record.revision) ||
          Number(record.revision) > document.revision ||
          Number(record.revision) < 2 ||
          typeof record.beforeHash !== 'string' ||
          !/^[0-9a-f]{64}$/.test(record.beforeHash) ||
          record.afterHash !== node.contentHash ||
          record.afterSpecHash !== microEditHash(JSON.stringify(node.spec ?? null))
        ) {
          throw conflict();
        }
        const sourceFile = this.safeFile(prefix + '.svg');
        if (fs.statSync(sourceFile).size > MAX_SVG_BYTES) throw conflict();
        const source = fs.readFileSync(sourceFile, 'utf8');
        if (microEditHash(source) !== record.beforeHash)
          throw new SvgStoreError('撤销前像无法通过内容校验。', 409, 'MICRO_EDIT_UNDO_CONFLICT');
        return commit(source, '已撤销图层编辑', record.beforeSpec);
      }
    );
  }

  private async withMicroEdit<T>(
    canvasId: string,
    nodeId: string,
    options: MicroEditOptions,
    edit: (
      document: SvgCanvasDocument,
      node: SvgArtboardNode,
      previous: string,
      commit: (
        svg: string,
        label: string,
        spec?: unknown
      ) => Promise<{
        document: SvgCanvasDocument;
        node: SvgArtboardNode;
        baseFrozenDrift: boolean;
        undoPath: string;
        undoRecordPath: string;
      }>
    ) => Promise<T>
  ): Promise<T> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    return this.withCanvasLock(canonicalCanvasId, async () => {
      const current = this.readDocument(canonicalCanvasId, false);
      checkRevision(current, options.expectedRevision);
      const node = current.nodes.find((entry) => entry.id === canonicalNodeId);
      if (!node) throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
      assertEditable(node, options);
      if (node.assembly || node.generationPending)
        throw new SvgStoreError(
          '请在实际源画板就绪后修改图层。',
          409,
          node.assembly ? 'ASSEMBLY_EDIT_REQUIRED' : 'ARTBOARD_BUSY'
        );
      if (
        options.baseContentHash !== undefined &&
        (typeof options.baseContentHash !== 'string' ||
          !/^[0-9a-f]{64}$/.test(options.baseContentHash))
      ) {
        throw new SvgStoreError('baseContentHash 必须是 SHA-256。', 400, 'INVALID_ARGS');
      }
      if (
        (options.expectedMutationRevision !== undefined &&
          (node.mutationRevision ?? 0) !== options.expectedMutationRevision) ||
        (options.baseContentHash !== undefined && options.baseContentHash !== node.contentHash)
      ) {
        throw new SvgStoreError(
          '画板内容已更新，请重读图层后再修改。',
          409,
          'ARTBOARD_CONTENT_CHANGED',
          { base_content_hash: node.contentHash }
        );
      }
      const previousContent = this.readVerifiedSvg(
        node.svgPath,
        node.contentHash,
        node.byteSize
      ).content.toString('utf8');
      return edit(current, node, previousContent, async (content, label, spec) => {
        const folder = this.ensureDir(
          path.join(this.canvasRootAbsolute(true)!, canonicalCanvasId, 'undo')
        );
        const undoPath = path.join(folder, canonicalNodeId + '.svg');
        const undoRecordPath = path.join(folder, canonicalNodeId + '.json');
        const result = await this.updateArtboard(
          canonicalCanvasId,
          canonicalNodeId,
          { force: options.force, locked: options.locked, content, spec },
          { path: undoPath, recordPath: undoRecordPath, content: previousContent, label }
        );
        return {
          ...result,
          baseFrozenDrift: hasFrozenBaseDrift(result.node),
          undoPath,
          undoRecordPath,
        };
      });
    });
  }

  private async updateArtboard(
    canvasId: string,
    nodeId: string,
    options: UpdateArtboardOptions,
    layerPatch?: { path: string; recordPath: string; content: string; label: string }
  ): Promise<ArtboardWriteReceipt> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    const current = this.readDocument(canonicalCanvasId, false);
    const completingBranch = options.generation === 'complete';
    const specReviewId = completingBranch ? undefined : options.reviewId;
    if (specReviewId !== undefined) checkTimelineReviewSubmission(options);
    const index = current.nodes.findIndex((item) => item.id === canonicalNodeId);
    if (index < 0) {
      checkRevision(current, options.expectedRevision);
      throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
    }
    const prior = current.nodes[index];
    const merge = mergeTargetRevision(
      current,
      options.expectedRevision,
      prior.mutationRevision,
      Boolean(
        options.reviewId ||
          options.repair?.reviewId ||
          prior.pendingReviewId ||
          prior.repairTask?.reviewId ||
          layerPatch
      )
    );
    assertEditable(prior, options);
    assertGenerationPending(prior, options.generation);
    assertRepairTarget(prior, options.repair);
    const contentChanged = assertBaseWrite(prior, options, layerPatch !== undefined);
    const repair = options.repair;
    const completingRepair = repair?.phase === 'complete';
    const storedId = completingRepair
      ? prior.repairTask?.reviewId
      : completingBranch
        ? prior.pendingReviewId
        : undefined;
    const requestedId = completingBranch ? options.reviewId : repair?.reviewId;
    if (storedId !== undefined && requestedId !== undefined && storedId !== requestedId) {
      throw new SvgStoreError('提交的评审贴与当前任务不符。', 409, 'REVIEW_CONFLICT', {
        reviewId: storedId,
      });
    }
    const reviewId = storedId ?? requestedId;
    const specReview =
      specReviewId !== undefined ? requireSpecReview(current, specReviewId, prior.id) : undefined;
    const reviewBinding =
      specReview ??
      (reviewId !== undefined
        ? requireOpenReview(
            current,
            reviewId,
            completingBranch ? 'branch' : 'in-place',
            completingBranch ? undefined : prior.id,
            completingBranch
              ? prior.pendingReviewRound
              : completingRepair
                ? prior.repairTask?.reviewRound
                : undefined
          )
        : undefined);
    if (
      completingBranch &&
      reviewBinding &&
      !current.edges?.some(
        (edge) => edge.fromId === reviewBinding.target.id && edge.toId === prior.id
      )
    ) {
      throw new SvgStoreError(
        '请恢复从评审原画板到衍生稿的连线后再提交。',
        409,
        'REVIEW_LINK_MISMATCH'
      );
    }
    if (prior.assembly && contentChanged) {
      throw new SvgStoreError(
        '组合装配画板的 SVG 由源部件自动生成，请通过组合接口或编辑源部件修改。',
        409,
        'ASSEMBLY_EDIT_REQUIRED',
        { nodeId: prior.id }
      );
    }
    let nextNode: SvgArtboardNode = {
      ...prior,
      ...(options.assetKind ? { assetKind: options.assetKind } : {}),
      ...(options.tags !== undefined ? { tags: normalizeSvgTags(options.tags) } : {}),
      ...(options.title !== undefined
        ? { title: sanitizeSvgTitle(options.title, prior.title) }
        : {}),
    };
    if (options.locked === false) {
      nextNode.locked = false;
    } else if (options.locked === true) {
      nextNode.locked = true;
    } else if (options.locked !== undefined) {
      throw new SvgStoreError('locked 必须是布尔值。', 400, 'INVALID_DOCUMENT');
    }

    const fullSvg = this.safeFile(prior.svgPath);
    if (options.repair) this.readVerifiedSvg(prior.svgPath, prior.contentHash, prior.byteSize);
    const svgText =
      options.content ??
      (specReviewId !== undefined
        ? this.readVerifiedSvg(prior.svgPath, prior.contentHash, prior.byteSize).content.toString(
            'utf8'
          )
        : fs.readFileSync(fullSvg, 'utf8'));
    const declared =
      options.spec === null
        ? undefined
        : options.spec !== undefined &&
            (!options.companionSpec || prior.spec?.source !== 'explicit')
          ? this.resolveExplicitSpec(options.spec)
          : this.declaredSpec(prior.spec, prior.assembly);
    const structure = inspectSvgStructure(svgText);
    if (
      (options.generation === 'complete' || options.repair?.phase === 'complete') &&
      !structure.hasArtwork
    ) {
      throw new SvgStoreError(
        '请提供实际生成的 SVG 内容，占位仍在生成中。',
        400,
        'EMPTY_GENERATION'
      );
    }
    const info = applySvgSpec(structure, declared, prior.assembly?.parts.length, svgText);
    await options.preflight?.(svgText, info);
    const { spec: effectiveSpec, capabilities } = info;
    if (specReview) {
      const { trackIds, animationId } = specReview.timelineTarget;
      const before = prior.spec?.timeline;
      const after = effectiveSpec?.timeline;
      type TrackScope = Pick<NonNullable<typeof before>, 'tracks'> | undefined;
      const tracksChanged = (a: TrackScope, b: TrackScope) =>
        trackIds.some(
          (id) =>
            !isDeepStrictEqual(
              a?.tracks?.find((track) => track.id === id),
              b?.tracks?.find((track) => track.id === id)
            )
        );
      const clipChanged = (id: string) =>
        tracksChanged(
          before?.animations?.find((clip) => clip.id === id),
          after?.animations?.find((clip) => clip.id === id)
        );
      const changed =
        typeof animationId === 'string'
          ? clipChanged(animationId)
          : tracksChanged(before, after) ||
            [
              ...new Set(
                [...(before?.animations ?? []), ...(after?.animations ?? [])].map(({ id }) => id)
              ),
            ].some(clipChanged);
      if (!changed) {
        throw new SvgStoreError(
          '提交的 Spec 未修改待办选中的轨道。',
          409,
          'TIMELINE_REVIEW_TRACKS_UNCHANGED',
          { reviewId: specReviewId, trackIds, ...(animationId ? { animationId } : {}) }
        );
      }
    }

    const changes = new Map<string, string>();
    if (layerPatch) {
      changes.set(layerPatch.path, layerPatch.content);
      const record: MicroEditUndo = {
        nodeId: prior.id,
        revision: current.revision + 1,
        beforeHash: prior.contentHash,
        afterHash: info.contentHash,
        afterSpecHash: microEditHash(JSON.stringify(effectiveSpec ?? null)),
        ...(prior.spec?.source === 'explicit' ? { beforeSpec: prior.spec } : {}),
      };
      changes.set(layerPatch.recordPath, JSON.stringify(record));
    }
    if (contentChanged && options.content !== undefined) changes.set(fullSvg, options.content);

    nextNode = {
      ...nextNode,
      viewBox: info.viewBox,
      byteSize: info.byteSize,
      contentHash: info.contentHash,
      layers: info.layers,
      capabilities,
      qa: info.qa,
    };
    if (options.freezeBase !== undefined) {
      nextNode.baseFrozenHash = options.freezeBase ? info.contentHash : null;
    } else if (options.baseFrozenHash !== undefined) {
      nextNode.baseFrozenHash = options.baseFrozenHash;
    }
    if (options.coverTimeMs === null) delete nextNode.coverTimeMs;
    else if (options.coverTimeMs !== undefined) nextNode.coverTimeMs = options.coverTimeMs;
    if (contentChanged || options.generation) {
      delete nextNode.generationPending;
      delete nextNode.pendingReviewId;
      delete nextNode.pendingReviewRound;
    }
    if (options.repair?.phase === 'begin') {
      if (!structure.hasArtwork) {
        throw new SvgStoreError('空白画板没有可返修内容。', 409, 'EMPTY_REPAIR_SOURCE');
      }
      nextNode.workStatus = 'repairing';
      const summary =
        activityText(options.repair.summary, 80) ?? activityText(reviewBinding?.review.comment, 80);
      nextNode.repairTask = {
        id: randomUUID(),
        baseContentHash: prior.contentHash,
        ...(summary ? { summary } : {}),
        ...(reviewBinding
          ? { reviewId: reviewBinding.stamp.id, reviewRound: reviewBinding.review.round }
          : {}),
        ...(prior.workStatus === 'review' || prior.workStatus === 'failed'
          ? { previousStatus: prior.workStatus }
          : {}),
      };
    } else if (options.repair || options.generation === 'complete') {
      const status =
        options.repair?.phase === 'cancel'
          ? prior.repairTask?.previousStatus
          : options.repair?.phase === 'fail'
            ? 'failed'
            : 'review';
      delete nextNode.repairTask;
      if (status) nextNode.workStatus = status;
      else delete nextNode.workStatus;
    } else if (prior.repairTask && layerPatch) {
      if (info.contentHash !== prior.contentHash) {
        nextNode.repairTask = {
          ...prior.repairTask,
          baseContentHash: info.contentHash,
          requiresBaseConfirmation: true,
        };
      }
    } else if (
      info.contentHash !== prior.contentHash ||
      (!prior.repairTask &&
        JSON.stringify(effectiveSpec ?? null) !== JSON.stringify(prior.spec ?? null))
    ) {
      delete nextNode.repairTask;
      delete nextNode.workStatus;
    }
    if (effectiveSpec) {
      nextNode.spec = effectiveSpec;
    } else {
      delete nextNode.spec;
    }

    const nextNodes = current.nodes.slice();
    nextNodes[index] = nextNode;

    // Auto-sync any assembly artboards in this canvas (multi-hop DAG topological order)
    if (contentChanged || options.spec !== undefined || options.title !== undefined) {
      this.propagateDependentAssemblies(nextNodes, [canonicalNodeId], changes, {
        force: options.force,
      });
    }

    const updated: SvgCanvasDocument = {
      ...current,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
      nodes: nextNodes,
    };
    if (reviewBinding && (completingBranch || completingRepair || specReview)) {
      const resolutionSummary =
        activityText(completingRepair ? repair?.summary : options.summary, 120) ??
        (completingBranch
          ? '已生成衍生返修稿'
          : completingRepair
            ? (prior.repairTask?.summary ?? '已完成原地返修')
            : '已更新动画轨道');
      updated.items = current.items?.map((item) =>
        item.id === reviewBinding.stamp.id
          ? {
              ...reviewBinding.stamp,
              label: '待复审',
              review: {
                ...reviewBinding.review,
                status: 'revised',
                resolvedByNodeId: nextNode.id,
                resolutionSummary,
                revisedAtRevision: updated.revision,
                updatedAt: updated.updatedAt,
              },
            }
          : item
      );
    }
    const activity: ArtboardActivity | undefined = layerPatch
      ? { kind: 'patch_layer', label: layerPatch.label, status: 'done' }
      : updateActivity(options, activityText(repair?.summary, 80) ?? prior.repairTask?.summary);
    if (activity) stampArtboardActivity(nextNode, updated, activity);
    this.writeDocumentWithFiles(updated, changes);
    return { document: updated, node: nextNode, ...merge };
  }

  private propagateDependentAssemblies(
    nodes: SvgArtboardNode[],
    changedSourceIds: string[],
    changes: Map<string, string>,
    options: { force?: boolean } = {}
  ): void {
    const indexById = new Map(nodes.map((node, idx) => [node.id, idx]));
    const dependentsBySource = new Map<string, Set<string>>();
    for (const node of nodes) {
      if (!node.assembly) continue;
      for (const part of node.assembly.parts) {
        let deps = dependentsBySource.get(part.sourceNodeId);
        if (!deps) {
          deps = new Set<string>();
          dependentsBySource.set(part.sourceNodeId, deps);
        }
        deps.add(node.id);
      }
    }

    const reachable = new Set<string>();
    const explore = [...changedSourceIds];
    while (explore.length > 0) {
      const src = explore.shift()!;
      const deps = dependentsBySource.get(src);
      if (!deps) continue;
      for (const depId of deps) {
        if (reachable.has(depId)) continue;
        reachable.add(depId);
        explore.push(depId);
      }
    }
    if (reachable.size === 0) return;

    const indegree = new Map<string, number>();
    for (const depId of reachable) {
      const dep = nodes[indexById.get(depId)!];
      let count = 0;
      const seenParents = new Set<string>();
      for (const part of dep.assembly?.parts ?? []) {
        if (reachable.has(part.sourceNodeId) && !seenParents.has(part.sourceNodeId)) {
          seenParents.add(part.sourceNodeId);
          count += 1;
        }
      }
      indegree.set(depId, count);
    }

    const ready: string[] = [];
    for (const [depId, deg] of indegree) {
      if (deg === 0) ready.push(depId);
    }

    const order: string[] = [];
    while (ready.length > 0) {
      const depId = ready.shift()!;
      order.push(depId);
      const downstream = dependentsBySource.get(depId);
      if (!downstream) continue;
      for (const nextId of downstream) {
        if (!reachable.has(nextId)) continue;
        const nextDeg = (indegree.get(nextId) ?? 1) - 1;
        indegree.set(nextId, nextDeg);
        if (nextDeg === 0) ready.push(nextId);
      }
    }

    if (order.length !== reachable.size) {
      throw new SvgStoreError('组合装配存在循环引用，无法传播更新。', 400, 'ASSEMBLY_CYCLE');
    }

    for (const depId of order) {
      const idx = indexById.get(depId)!;
      const dep = nodes[idx];
      assertEditable(dep, { force: options.force });
      nodes[idx] = this.recomputeAssemblyNode(nodes, dep, changes, { skipUnchangedSvg: true });
    }
  }

  private resolveAssemblyParts(
    nodes: SvgArtboardNode[],
    assembly: SvgAssemblyConfig,
    changes?: ReadonlyMap<string, string>
  ): ResolvedAssemblyPart[] {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const resolved: ResolvedAssemblyPart[] = [];
    for (const part of assembly.parts) {
      const source = byId.get(part.sourceNodeId);
      if (!source) {
        throw new SvgStoreError(
          `组合部件 ${part.id} 引用的画板不存在：${part.sourceNodeId}`,
          404,
          'PART_NOT_FOUND'
        );
      }
      const fullSvg = this.safeFile(source.svgPath);
      const rawSvg = changes?.get(fullSvg) ?? fs.readFileSync(fullSvg, 'utf8');
      const info = applySvgSpec(
        inspectSvgStructure(rawSvg),
        this.declaredSpec(source.spec, source.assembly),
        undefined,
        rawSvg
      );
      resolved.push({
        part,
        title: source.title,
        rawSvg,
        viewBox: info.viewBox,
        spec: info.spec,
      });
    }
    return resolved;
  }

  private recomputeAssemblyNode(
    nodes: SvgArtboardNode[],
    node: SvgArtboardNode,
    changes: Map<string, string>,
    options: { overrideSpec?: unknown; skipUnchangedSvg?: boolean } = {}
  ): SvgArtboardNode {
    if (!node.assembly) return node;
    const resolved = this.resolveAssemblyParts(nodes, node.assembly, changes);
    const composedSvg = composeAssemblySvg(node.assembly, resolved);

    const mergedSpec = mergeAssemblySpecs(resolved);
    const { overrideSpec } = options;
    let declaredSpec: SvgAssetSpec | undefined;
    if (overrideSpec === null) {
      declaredSpec = mergedSpec;
    } else if (overrideSpec !== undefined) {
      declaredSpec = this.resolveExplicitSpec(overrideSpec);
    } else if (node.spec?.source === 'explicit') {
      declaredSpec = node.spec;
    } else {
      declaredSpec = mergedSpec;
    }

    const info = applySvgSpec(
      inspectSvgStructure(composedSvg),
      declaredSpec,
      node.assembly.parts.length,
      composedSvg
    );
    const { spec: effectiveSpec, capabilities } = info;
    const fullSvg = this.safeFile(node.svgPath);
    const stagedSvg = changes.get(fullSvg);
    const svgUnchanged =
      options.skipUnchangedSvg &&
      info.contentHash === node.contentHash &&
      (stagedSvg !== undefined
        ? stagedSvg === composedSvg
        : fs.existsSync(fullSvg) && fs.readFileSync(fullSvg).equals(Buffer.from(composedSvg)));
    if (!svgUnchanged) changes.set(fullSvg, composedSvg);

    const next: SvgArtboardNode = {
      ...node,
      viewBox: info.viewBox,
      byteSize: info.byteSize,
      contentHash: info.contentHash,
      layers: info.layers,
      capabilities,
      qa: info.qa,
    };
    delete next.generationPending;
    delete next.pendingReviewId;
    delete next.pendingReviewRound;
    if (!svgUnchanged) {
      delete next.repairTask;
      delete next.workStatus;
    }
    if (effectiveSpec) next.spec = effectiveSpec;
    else delete next.spec;
    return next;
  }

  async createAssemblyArtboard(
    canvasId: string,
    options: CanvasRevisionOptions & {
      title?: string;
      width?: number;
      height?: number;
      parts: unknown;
      groups?: unknown;
      x?: number;
      y?: number;
      spec?: unknown;
    }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, options?.expectedRevision);
      if (current.nodes.length >= MAX_SVG_CANVAS_NODES) {
        throw new SvgStoreError(
          `单张画布最多包含 ${MAX_SVG_CANVAS_NODES} 个 SVG 画板。`,
          400,
          'STORAGE_LIMIT'
        );
      }
      const availableIds = new Set(current.nodes.map((n) => n.id));
      const assembly = validateAssemblyConfig(
        {
          width: options.width,
          height: options.height,
          parts: options.parts,
          ...(options.groups !== undefined ? { groups: options.groups } : {}),
        },
        availableIds
      );
      const resolved = this.resolveAssemblyParts(current.nodes, assembly);
      const composedSvg = composeAssemblySvg(assembly, resolved);

      const nodeId = randomUUID();

      const declaredSpec =
        options.spec !== undefined
          ? this.resolveExplicitSpec(options.spec)
          : mergeAssemblySpecs(resolved);
      const info = applySvgSpec(
        inspectSvgStructure(composedSvg),
        declaredSpec,
        assembly.parts.length,
        composedSvg
      );
      const { spec: effectiveSpec, capabilities } = info;
      const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
      const canvasRoot = this.canvasRootAbsolute(true)!;
      const svgsDir = this.ensureDir(path.join(canvasRoot, canonicalCanvasId, 'svgs'));
      const position = this.nextNodePosition(
        current.nodes,
        info.displayWidth,
        info.displayHeight,
        options.x,
        options.y
      );

      const node: SvgArtboardNode = {
        id: nodeId,
        type: 'svg',
        title: sanitizeSvgTitle(options.title, '组合装配'),
        x: position.x,
        y: position.y,
        width: info.displayWidth,
        height: info.displayHeight,
        svgPath: this.svgRelativePath(canonicalCanvasId, nodeId),
        viewBox: info.viewBox,
        byteSize: info.byteSize,
        contentHash: info.contentHash,
        layers: info.layers,
        capabilities,
        qa: info.qa,
        ...(effectiveSpec ? { spec: effectiveSpec } : {}),
        assembly,
      };

      const updated: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: [...current.nodes, node],
      };
      stampArtboardActivity(node, updated, {
        kind: 'compose',
        label: '已更新组合装配',
        status: 'done',
      });
      this.writeDocumentWithFiles(
        updated,
        new Map([[path.join(svgsDir, nodeId + '.svg'), composedSvg]])
      );
      return { document: updated, node };
    });
  }

  async updateAssemblyArtboard(
    canvasId: string,
    nodeId: string,
    options: CanvasRevisionOptions & {
      title?: string;
      width?: number;
      height?: number;
      parts?: unknown;
      groups?: unknown;
      spec?: unknown;
      force?: boolean;
    }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
    return this.withCanvasLock(canvasId, () => {
      canvasId = normalizeUuid(canvasId, '画布标识');
      nodeId = normalizeUuid(nodeId, '画板标识');

      const current = this.readDocument(canvasId, false);
      checkRevision(current, options?.expectedRevision);
      const index = current.nodes.findIndex((item) => item.id === nodeId);
      if (index < 0) {
        throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
      }
      const prior = current.nodes[index];
      assertEditable(prior, { force: options.force });
      const availableIds = new Set(current.nodes.map((n) => n.id));
      const nextAssembly = validateAssemblyConfig(
        {
          width: options.width ?? prior.assembly?.width ?? prior.viewBox.width,
          height: options.height ?? prior.assembly?.height ?? prior.viewBox.height,
          parts: options.parts ?? prior.assembly?.parts,
          groups: options.groups !== undefined ? options.groups : prior.assembly?.groups,
        },
        availableIds,
        nodeId
      );
      assertNoAssemblyCycle(current.nodes, nodeId, nextAssembly);

      const draftNode: SvgArtboardNode = {
        ...prior,
        ...(options.title !== undefined
          ? { title: sanitizeSvgTitle(options.title, prior.title) }
          : {}),
        assembly: nextAssembly,
      };
      const changes = new Map<string, string>();
      const nextNode = this.recomputeAssemblyNode(current.nodes, draftNode, changes, {
        overrideSpec: options.spec,
      });

      const nextNodes = current.nodes.slice();
      nextNodes[index] = nextNode;
      this.propagateDependentAssemblies(nextNodes, [nodeId], changes, { force: options.force });
      const updated: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: nextNodes,
      };
      stampArtboardActivity(nextNode, updated, {
        kind: 'compose',
        label: '已更新组合装配',
        status: 'done',
      });
      this.writeDocumentWithFiles(updated, changes);
      return { document: updated, node: nextNode };
    });
  }

  async duplicateArtboard(
    canvasId: string,
    nodeId: string,
    options?: CanvasRevisionOptions & {
      x?: number;
      y?: number;
      title?: string;
      groupId?: string;
      sourceCanvasId?: string;
      expectedSourceRevision?: number;
      copiedNodeIds?: Record<string, unknown>;
    }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const sourceCanvasId =
      options?.sourceCanvasId === undefined
        ? canonicalCanvasId
        : normalizeUuid(options.sourceCanvasId, '源画布标识');
    // Capture both the node and the bytes before taking the destination lock.
    const snapshot =
      sourceCanvasId === canonicalCanvasId
        ? undefined
        : await this.readNodeSvgSnapshot(sourceCanvasId, nodeId);
    if (snapshot) checkRevision(snapshot.document, options?.expectedSourceRevision);
    return this.withCanvasLock(canvasId, () => {
      const canonicalNodeId = normalizeUuid(nodeId, '画板标识');

      const current = this.readDocument(canonicalCanvasId, false);
      checkRevision(current, options?.expectedRevision);
      if (current.nodes.length >= MAX_SVG_CANVAS_NODES) {
        throw new SvgStoreError(
          `单张画布最多包含 ${MAX_SVG_CANVAS_NODES} 个 SVG 画板。`,
          400,
          'STORAGE_LIMIT'
        );
      }
      const source = snapshot?.node ?? current.nodes.find((item) => item.id === canonicalNodeId);
      if (!source) {
        throw new SvgStoreError('要复制的 SVG 画板不存在。', 404, 'NOT_FOUND');
      }
      const svgContent =
        snapshot?.content ?? fs.readFileSync(this.safeFile(source.svgPath), 'utf8');
      const newId = randomUUID();
      const canvasRoot = this.canvasRootAbsolute(true)!;
      const svgsDir = this.ensureDir(path.join(canvasRoot, canonicalCanvasId, 'svgs'));

      const clonedNode: SvgArtboardNode = {
        ...source,
        id: newId,
        title: sanitizeSvgTitle(options?.title ?? `${source.title} 副本`, 'SVG 副本'),
        x: finiteInRange(options?.x ?? source.x + 28, MIN_COORD, MAX_COORD, '画板 X 坐标'),
        y: finiteInRange(options?.y ?? source.y + 28, MIN_COORD, MAX_COORD, '画板 Y 坐标'),
        svgPath: this.svgRelativePath(canonicalCanvasId, newId),
        ...(source.assembly ? { assembly: JSON.parse(JSON.stringify(source.assembly)) } : {}),
        ...(source.spec ? { spec: JSON.parse(JSON.stringify(source.spec)) } : {}),
        ...(options?.groupId && ITEM_ID_PATTERN.test(options.groupId)
          ? { groupId: options.groupId }
          : {}),
      };
      if (!options?.groupId) delete clonedNode.groupId;
      if (snapshot) {
        clonedNode.title = source.title;
        delete clonedNode.sourceAssetPath;
        delete clonedNode.deliveredAssetPath;
        delete clonedNode.agentId;
        delete clonedNode.baseFrozenHash;
        if (source.assembly) {
          const parts = source.assembly.parts.map((part) => ({
            ...part,
            sourceNodeId: options?.copiedNodeIds?.[part.sourceNodeId],
          }));
          if (parts.every((part) => part.sourceNodeId !== undefined)) {
            clonedNode.assembly = validateAssemblyConfig(
              { ...source.assembly, parts },
              new Set(current.nodes.map((node) => node.id)),
              newId
            );
          } else {
            delete clonedNode.assembly;
          }
        }
      }
      delete clonedNode.locked;
      delete clonedNode.generationPending;
      delete clonedNode.pendingReviewId;
      delete clonedNode.pendingReviewRound;
      delete clonedNode.repairTask;
      delete clonedNode.workStatus;
      delete clonedNode.lastActivity;

      const updated: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: [...current.nodes, clonedNode],
      };
      this.writeDocumentWithFiles(
        updated,
        new Map([[path.join(svgsDir, newId + '.svg'), svgContent]])
      );
      return { document: updated, node: clonedNode };
    });
  }

  async reserveImage(canvasId: string, options: ImagePlacement = {}) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const merge = mergeTargetRevision(current, options.expectedRevision, 1);
      const now = new Date().toISOString();
      const generation = this.imageGeneration(options);
      const [w, h] = (generation?.aspectRatio ?? '1:1').split(':').map(Number);
      const scale = 384 / Math.max(w, h);
      const item = this.newImageCard(
        current,
        options,
        Math.round(w * scale),
        Math.round(h * scale)
      );
      item.status = 'generating';
      const draft = normalizeImageSlotDraft(options.slotDraft);
      const refs =
        generation?.refs ??
        (options.referenceItemIds === undefined
          ? undefined
          : this.snapshotReferences(current, options.referenceItemIds).map(
              ({ snapshot }) => snapshot
            ));
      item.generation = {
        ...generation,
        ...(refs ? { refs } : {}),
        attemptId: randomUUID(),
        startedAt: now,
        updatedAt: now,
      };
      if (draft) item.slotDraft = draft;
      const linkedIds = options.linkRefs ? refs?.map(({ itemId }) => itemId) : undefined;
      return {
        ...this.commitImage(current, item, options.linkFrom, undefined, linkedIds),
        ...merge,
      };
    });
  }

  /** Resolve the validated resource directory for a persisted canvas. */
  getCanvasDataDir(canvasId: string): string {
    const id = normalizeUuid(canvasId, '画布标识');
    this.assertStorageShape();
    this.readDocument(id, false);
    return this.ensureDir(path.join(this.canvasRootAbsolute(true)!, id));
  }

  async snapshotImageReferences(canvasId: string, referenceItemIds: string[]) {
    return this.withDocumentSnapshot(canvasId, (current) =>
      this.snapshotReferences(current, referenceItemIds)
    );
  }

  private snapshotReferences(current: SvgCanvasDocument, ids: string[]) {
    let totalBytes = 0;
    return this.referenceIds(ids).map((itemId, order) => {
      const item = current.items?.find((entry) => entry.id === itemId);
      if (item?.type !== 'image')
        throw new SvgStoreError('参考图片卡不存在。', 400, 'INVALID_IMAGE_REFERENCE', { itemId });
      if (!item.imagePath || (item.status !== undefined && item.status !== 'ready'))
        throw new SvgStoreError('参考图片卡尚未就绪。', 409, 'IMAGE_REFERENCE_UNAVAILABLE', {
          itemId,
        });
      try {
        const filePath = this.canvasImageFile(current.id, item.imagePath);
        const { mimeType, byteSize } = this.statImageFile(filePath);
        totalBytes += byteSize;
        if (totalBytes > MAX_CANVAS_REFERENCE_BYTES)
          throw new SvgStoreError('参考图片总容量超出限制。', 400, 'IMAGE_REFERENCE_LIMIT');
        const content = fs.readFileSync(filePath);
        const { naturalWidth, naturalHeight, assetHash } = this.validateImageBytes(
          content,
          mimeType
        );
        if (item.assetHash && item.assetHash !== assetHash)
          throw new SvgStoreError('参考图片文件与记录的版本不一致。', 409, 'IMAGE_ASSET_CHANGED');
        const snapshot: SvgImageReferenceSnapshot = {
          itemId,
          order,
          role: 'reference',
          imagePath: item.imagePath,
          naturalWidth,
          naturalHeight,
          assetHash,
          ...(item.crop ? { crop: item.crop } : {}),
        };
        return { snapshot, content, mimeType, filePath };
      } catch (error) {
        if (!(error instanceof SvgStoreError) || error.code === 'IMAGE_REFERENCE_LIMIT')
          throw error;
        throw new SvgStoreError(
          '参考图片文件缺失或不符合要求。',
          409,
          'IMAGE_REFERENCE_UNAVAILABLE',
          {
            itemId,
            reason: error.code,
          }
        );
      }
    });
  }

  private referenceIds(ids: string[]): string[] {
    if (
      !Array.isArray(ids) ||
      ids.length > MAX_SVG_CANVAS_ITEMS ||
      ids.some((id) => typeof id !== 'string' || !REVIEW_ITEM_ID.test(id))
    )
      throw new SvgStoreError('参考图片 ID 列表无效。', 400, 'INVALID_IMAGE_REFERENCE');
    return [...new Set(ids)];
  }

  private normalizeLayoutItems(
    current: SvgCanvasDocument,
    input: unknown,
    validGroupIds: Set<string>
  ) {
    if (!Array.isArray(input) || input.length > MAX_SVG_CANVAS_ITEMS)
      return normalizeCanvasItems(input, validGroupIds);
    const existing = new Map(current.items?.map((item) => [item.id, item]));
    const protectedItems = input.map((entry) => {
      const raw = asRecord(entry);
      if (!raw) return entry;
      const prior = typeof raw.id === 'string' ? existing.get(raw.id.trim()) : undefined;
      if (prior?.type === 'image') {
        if (raw.type !== 'image')
          throw new SvgStoreError('无法通过布局保存更改图片卡类型。', 400, 'INVALID_DOCUMENT', {
            itemId: prior.id,
          });
        const item = {
          ...prior,
          x: raw.x ?? prior.x,
          y: raw.y ?? prior.y,
          width: raw.width ?? prior.width,
          height: raw.height ?? prior.height,
          groupId: raw.groupId,
          locked: raw.locked ?? prior.locked,
          name: raw.name,
          opacity: raw.opacity,
          adjustments: raw.adjustments,
          slotDraft: raw.slotDraft,
          crop: raw.crop,
        };
        if (
          prior.imagePath &&
          prior.status !== 'generating' &&
          typeof raw.imagePath === 'string' &&
          raw.imagePath !== prior.imagePath &&
          SAFE_IMAGE_NAME_PATTERN.test(raw.imagePath)
        ) {
          const { content, mimeType } = this.readImageFile(current.id, raw.imagePath);
          const { naturalWidth, naturalHeight, assetHash } = this.validateImageBytes(
            content,
            mimeType
          );
          Object.assign(item, { imagePath: raw.imagePath, naturalWidth, naturalHeight, assetHash });
        }
        return item;
      }
      if (prior?.type === 'video') {
        if (raw.type !== 'video') {
          throw new SvgStoreError('无法通过布局保存更改视频卡类型。', 400, 'INVALID_DOCUMENT', {
            itemId: prior.id,
          });
        }
        return {
          ...prior,
          x: raw.x ?? prior.x,
          y: raw.y ?? prior.y,
          width: raw.width ?? prior.width,
          height: raw.height ?? prior.height,
          groupId: raw.groupId,
          locked: raw.locked ?? prior.locked,
          name: raw.name ?? prior.name,
          muted: raw.muted ?? prior.muted,
          loop: raw.loop ?? prior.loop,
          naturalWidth: raw.naturalWidth ?? prior.naturalWidth,
          naturalHeight: raw.naturalHeight ?? prior.naturalHeight,
          durationSec: raw.durationSec ?? prior.durationSec,
          slotDraft: raw.slotDraft ?? prior.slotDraft,
        };
      }
      if (raw.type === 'video') {
        const videoPath = typeof raw.videoPath === 'string' ? raw.videoPath.trim() : '';
        if (!videoPath || !SAFE_VIDEO_NAME_PATTERN.test(videoPath)) {
          return {
            ...raw,
            videoPath: '',
            status: raw.status === 'stopped' || raw.status === 'failed' ? raw.status : undefined,
            generation: undefined,
            assetHash: undefined,
            mutationRevision: undefined,
          };
        }
        this.statVideoFile(this.canvasVideoFile(current.id, videoPath));
        return {
          ...raw,
          videoPath,
          status: 'ready',
          generation: undefined,
          mutationRevision: undefined,
        };
      }
      if (raw.type !== 'image') return raw;
      const imagePath = typeof raw.imagePath === 'string' ? raw.imagePath.trim() : '';
      if (!imagePath) {
        return {
          ...raw,
          imagePath: '',
          status: undefined,
          generation: undefined,
          assetHash: undefined,
          mutationRevision: undefined,
        };
      }
      const { content, mimeType } = this.readImageFile(current.id, imagePath);
      const { naturalWidth, naturalHeight, assetHash } = this.validateImageBytes(content, mimeType);
      return {
        ...raw,
        imagePath,
        status: 'ready',
        generation: undefined,
        mutationRevision: undefined,
        naturalWidth,
        naturalHeight,
        assetHash,
      };
    });
    return normalizeCanvasItems(protectedItems, validGroupIds);
  }

  /** Resolve an image materialized by Maker in the same bound project. */
  resolveGeneratedProjectImage(relative: string): string {
    if (
      !this.projectRoot ||
      !/^assets\/image\/[a-zA-Z0-9_.-]+\.(?:png|jpe?g|webp|gif)$/i.test(relative)
    )
      throw new SvgStoreError('生成图片路径超出绑定项目的图片目录。', 400, 'UNSAFE_PATH');
    return this.safeFile(relative);
  }

  async pushImage(canvasId: string, options: ImagePushOptions) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const prior =
        options.itemId === undefined
          ? undefined
          : this.imageTarget(current, options.itemId, options);
      const merge = mergeTargetRevision(
        current,
        options.expectedRevision,
        prior ? this.imageAttemptRevision(prior, options) : 1
      );
      const { bytes, ext, naturalWidth, naturalHeight, assetHash } = this.readImagePayload(options);
      if (prior) this.checkImageAttempt(prior, options, 'push', options.recoverStopped);
      const scale = Math.min(1, 520 / Math.max(naturalWidth, naturalHeight));
      const item = {
        ...(prior ??
          this.newImageCard(
            current,
            options,
            Math.round(naturalWidth * scale),
            Math.round(naturalHeight * scale)
          )),
        imagePath: randomUUID() + '.' + ext,
        naturalWidth,
        naturalHeight,
        assetHash,
        status: 'ready' as const,
      };
      const meta = prior ? prior.generation : this.imageGeneration(options);
      const generation = { ...meta, updatedAt: new Date().toISOString() };
      if (!prior && options.allowLocked && meta) {
        const original = normalizeImageGeneration(options.generation);
        generation.attemptId = original?.attemptId;
        generation.startedAt = original?.startedAt;
      }
      delete generation.error;
      if (generation.jobId || generation.executionState || generation.deliveryState) {
        generation.executionState = options.allowLocked
          ? (options.executionState ?? 'succeeded')
          : 'succeeded';
        generation.deliveryState = options.allowLocked
          ? (options.deliveryState ?? 'delivered')
          : 'delivered';
        generation.recoverable = options.allowLocked ? (options.recoverable ?? false) : false;
        delete generation.stopWaiting;
      }
      if (meta) item.generation = generation;
      return { ...this.commitImage(current, item, options.linkFrom, bytes), ...merge };
    });
  }

  async failImage(
    canvasId: string,
    itemId: string,
    errorMessage: string,
    options: ImageSettlement = {}
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const prior = this.imageTarget(current, itemId, options);
      const merge = mergeTargetRevision(
        current,
        options.expectedRevision,
        this.imageAttemptRevision(prior, options)
      );
      this.checkImageAttempt(prior, options, 'fail');
      const generation = {
        ...prior.generation,
        error: activityText(errorMessage, 500) ?? '图片处理未完成。',
        updatedAt: new Date().toISOString(),
      };
      if (options.executionState || generation.jobId || generation.executionState)
        generation.executionState = options.executionState ?? 'failed';
      if (options.deliveryState !== undefined) generation.deliveryState = options.deliveryState;
      if (options.recoverable !== undefined) generation.recoverable = options.recoverable;
      if (options.stopWaiting !== undefined) generation.stopWaiting = options.stopWaiting;
      return { ...this.commitImage(current, { ...prior, status: 'failed', generation }), ...merge };
    });
  }

  async cancelImage(
    canvasId: string,
    itemId: string,
    options: ImageAttempt & { preserveSlot?: boolean } = {}
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const item = this.imageTarget(current, itemId, options);
      const merge = mergeTargetRevision(
        current,
        options.expectedRevision,
        this.imageAttemptRevision(item, options)
      );
      this.checkImageAttempt(item, options, 'cancel');
      if (item.imagePath || options.preserveSlot || this.isTrackedImage(item)) {
        return {
          ...this.commitImage(current, {
            ...item,
            status: 'stopped',
            generation: {
              ...item.generation,
              stopWaiting: true,
              executionState: item.generation?.executionState === 'unknown' ? 'unknown' : 'stopped',
              updatedAt: new Date().toISOString(),
            },
          }),
          ...merge,
        };
      }
      const document: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        items: current.items?.filter((entry) => entry.id !== item.id),
        edges: current.edges?.filter(({ fromId, toId }) => fromId !== item.id && toId !== item.id),
        zOrder: current.zOrder?.filter((id) => id !== item.id),
      };
      this.writeDocument(document);
      return { document, item, ...merge };
    });
  }

  async updateImageItem(
    canvasId: string,
    itemId: string,
    patch: {
      name?: string;
      opacity?: number;
      adjustments?: unknown;
      locked?: boolean;
      generation?: unknown;
      slotDraft?: unknown;
      referenceItemIds?: string[];
      crop?: unknown;
    },
    expectedRevision?: number
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const prior = this.imageTarget(current, itemId, { expectedRevision }, patch.locked === false);
      const merge = mergeTargetRevision(current, expectedRevision, prior.mutationRevision);
      const item = { ...prior };
      if (patch.name !== undefined) item.name = activityText(patch.name, 64);
      if (patch.opacity !== undefined) item.opacity = clampNum(patch.opacity, 0.05, 1, 1);
      if (patch.adjustments !== undefined)
        item.adjustments = normalizeImageAdjustments(patch.adjustments);
      if (patch.locked !== undefined) {
        if (patch.locked === true) item.locked = true;
        else delete item.locked;
      }
      if (patch.generation !== undefined) {
        const { agentId, prompt } = normalizeImageGeneration(patch.generation) ?? {};
        // Legacy PATCH callers can change presentation metadata on settled local slots.
        if (prior.status === 'ready' && !this.isTrackedImage(prior) && (agentId || prompt))
          item.generation = {
            ...prior.generation,
            ...(agentId ? { agentId } : {}),
            ...(prompt ? { prompt } : {}),
          };
      }
      if (patch.crop !== undefined) item.crop = normalizeImageCrop(patch.crop);
      if (patch.slotDraft !== undefined) item.slotDraft = normalizeImageSlotDraft(patch.slotDraft);
      const nextReferences =
        patch.referenceItemIds ??
        (patch.slotDraft !== undefined
          ? (item.slotDraft?.referenceItemIds ??
            (prior.slotDraft?.referenceItemIds ? [] : undefined))
          : undefined);
      const referenceIds =
        nextReferences === undefined ? undefined : this.referenceIds(nextReferences);
      if (referenceIds) item.slotDraft = { ...item.slotDraft, referenceItemIds: referenceIds };
      return { ...this.commitImage(current, item, undefined, undefined, referenceIds), ...merge };
    });
  }

  private imageGeneration(options: ImagePlacement) {
    const explicit = normalizeImageGeneration(options.generation);
    for (const key of [
      'attemptId',
      'startedAt',
      'updatedAt',
      'error',
      'jobId',
      'requestId',
      'batchId',
      'batchIndex',
      'batchSize',
      'executionState',
      'deliveryState',
      'recoverable',
      'stopWaiting',
    ] as const) {
      if (explicit) delete explicit[key];
    }
    const direct = normalizeImageGeneration(options);
    const meta = { ...explicit, ...direct };
    for (const field of ['attemptId', 'startedAt', 'updatedAt', 'error', 'stopWaiting'] as const)
      delete meta[field];
    return Object.keys(meta).length ? meta : undefined;
  }

  private imageTarget(
    current: SvgCanvasDocument,
    itemId: string,
    options: ImageAttempt,
    unlock = false
  ): SvgImageItem {
    const entry = current.items?.find((item) => item.id === itemId);
    if (entry?.type !== 'image') {
      checkRevision(current, options.expectedRevision);
      throw new SvgStoreError('图片卡不存在。', 404, 'NOT_FOUND');
    }
    if (entry.locked && !unlock && options.allowLocked !== true) {
      checkRevision(current, options.expectedRevision);
      throw new SvgStoreError('图片卡已锁定。', 409, 'ITEM_LOCKED', { itemId });
    }
    return entry;
  }

  private isTrackedImage(item: SvgImageItem): boolean {
    const { provider, jobId } = item.generation ?? {};
    return Boolean(jobId) || provider === 'maker' || provider === 'custom';
  }

  private imageAttemptRevision(item: SvgImageItem, options: ImageAttempt) {
    // A trusted settlement with the exact attempt can merge across user layout changes or locking.
    return options.allowLocked === true &&
      options.attemptId &&
      options.attemptId === item.generation?.attemptId
      ? 1
      : item.mutationRevision;
  }

  private checkImageAttempt(
    item: SvgImageItem,
    options: ImageAttempt,
    action: 'push' | 'fail' | 'cancel',
    recoverStopped = false
  ): void {
    const attemptId = item.generation?.attemptId;
    const legacyFailure =
      action === 'fail' &&
      item.status === 'generating' &&
      !item.locked &&
      !item.imagePath &&
      !this.isTrackedImage(item) &&
      !item.generation?.requestId &&
      !item.generation?.executionState;
    const deliberateRecovery =
      action === 'push' &&
      recoverStopped &&
      options.allowLocked === true &&
      item.status === 'stopped' &&
      this.isTrackedImage(item) &&
      attemptId !== undefined &&
      options.attemptId === attemptId;
    if (
      (!deliberateRecovery &&
        item.status !== 'generating' &&
        (item.status !== 'failed' || (action === 'fail' && !options.allowLocked))) ||
      ((options.attemptId !== undefined || (action !== 'cancel' && !legacyFailure)) &&
        options.attemptId !== attemptId)
    ) {
      throw new SvgStoreError('图片卡槽已完成或属于其他生成任务。', 409, 'IMAGE_ATTEMPT_CONFLICT', {
        itemId: item.id,
      });
    }
  }

  private newImageCard(
    current: SvgCanvasDocument,
    options: ImagePlacement,
    naturalWidth: number,
    naturalHeight: number
  ): SvgImageItem {
    if ((current.items?.length ?? 0) >= MAX_SVG_CANVAS_ITEMS)
      throw new SvgStoreError('画布对象数量已达上限。', 413, 'STORAGE_LIMIT');
    const width = finiteInRange(
      options.width ?? Math.max(24, naturalWidth),
      24,
      MAX_SIZE,
      '图片宽度'
    );
    const height = finiteInRange(
      options.height ?? Math.max(24, naturalHeight),
      24,
      MAX_SIZE,
      '图片高度'
    );
    const position = this.nextNodePosition(
      [...current.nodes, ...(current.items ?? [])].filter((item) => item.type !== 'frame'),
      width,
      height,
      options.x,
      options.y
    );
    return {
      id: randomUUID(),
      type: 'image',
      imagePath: '',
      naturalWidth,
      naturalHeight,
      ...position,
      width,
      height,
      name: sanitizeSvgTitle(options.name ?? options.title, '图片').slice(0, 64),
    };
  }

  private readImagePayload(
    options: Pick<ImagePushOptions, 'filePath' | 'mimeType' | 'dataBase64'>
  ) {
    const { filePath, mimeType, dataBase64 } = options;
    let bytes: Buffer;
    let embeddedMime: string | undefined;
    if (filePath && dataBase64 === undefined) {
      const stat = storedStat(filePath);
      if (!stat?.isFile()) throw new SvgStoreError('本地图片文件不存在。', 404, 'NOT_FOUND');
      if (stat.size > MAX_CANVAS_IMAGE_BYTES)
        throw new SvgStoreError('单张图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
      bytes = fs.readFileSync(filePath);
    } else if (typeof dataBase64 === 'string' && !filePath) {
      const data = dataBase64.trim();
      const prefix = /^data:([a-z]+\/[a-z0-9.+-]+);base64,/i.exec(data);
      embeddedMime = prefix?.[1];
      const encoded = prefix ? data.slice(prefix[0].length) : data;
      if (encoded.length > Math.ceil(MAX_CANVAS_IMAGE_BYTES / 3) * 4)
        throw new SvgStoreError('单张图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
        throw new SvgStoreError('图片 Base64 无效。', 400, 'INVALID_IMAGE');
      bytes = Buffer.from(encoded, 'base64');
      const canonical = bytes.toString('base64');
      if (canonical !== encoded && canonical.replace(/=+$/, '') !== encoded)
        throw new SvgStoreError('图片 Base64 无效。', 400, 'INVALID_IMAGE');
    } else {
      throw new SvgStoreError('请选择本地图片文件或 Base64。', 400, 'INVALID_ARGS');
    }
    const validated = this.validateImageBytes(bytes, mimeType);
    if (
      embeddedMime !== undefined &&
      IMAGE_MIME_TO_EXT[embeddedMime.toLowerCase()] !== validated.ext
    )
      throw new SvgStoreError('图片签名和 data URL 的 MIME 不一致。', 400, 'INVALID_IMAGE');
    return validated;
  }

  private validateImageBytes(bytes: Buffer, mimeType?: string) {
    if (bytes.length > MAX_CANVAS_IMAGE_BYTES)
      throw new SvgStoreError('单张图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
    const header = bytes.toString('ascii', 0, 12);
    const ext = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      ? 'png'
      : bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        ? 'jpg'
        : bytes.length >= 12 && header.startsWith('RIFF') && header.endsWith('WEBP')
          ? 'webp'
          : header.startsWith('GIF87a') || header.startsWith('GIF89a')
            ? 'gif'
            : undefined;
    if (
      !ext ||
      (mimeType !== undefined &&
        (typeof mimeType !== 'string' || IMAGE_MIME_TO_EXT[mimeType.trim().toLowerCase()] !== ext))
    )
      throw new SvgStoreError('图片签名无效，或和声明的 MIME 不一致。', 400, 'INVALID_IMAGE');
    let dimensions;
    try {
      if (
        ext === 'png' &&
        (bytes.length < 33 ||
          bytes.readUInt32BE(8) !== 13 ||
          bytes.toString('ascii', 12, 16) !== 'IHDR')
      )
        throw new Error('PNG IHDR 无效。');
      dimensions = readImageBufferDimensions(bytes);
    } catch {
      // Invalid or truncated image headers are rejected below.
    }
    if (
      !dimensions?.width ||
      !dimensions.height ||
      dimensions.width > MAX_CANVAS_IMAGE_SIDE ||
      dimensions.height > MAX_CANVAS_IMAGE_SIDE ||
      dimensions.width * dimensions.height > MAX_CANVAS_IMAGE_PIXELS
    )
      throw new SvgStoreError('无法读取支持范围内的图片尺寸。', 400, 'INVALID_IMAGE');
    return {
      bytes,
      ext,
      mimeType: EXT_TO_IMAGE_MIME[ext],
      naturalWidth: dimensions.width,
      naturalHeight: dimensions.height,
      assetHash: createHash('sha256').update(bytes).digest('hex'),
    };
  }

  private commitImage(
    current: SvgCanvasDocument,
    item: SvgImageItem,
    linkFrom?: ArtboardLinkFrom,
    bytes?: Buffer,
    referenceIds?: string[]
  ) {
    const previousItems = current.items ?? [];
    const items = previousItems.some((entry) => entry.id === item.id)
      ? previousItems.map((entry) => (entry.id === item.id ? item : entry))
      : [...previousItems, item];
    const existing = current.edges ?? [];
    let edges = existing;
    if (referenceIds !== undefined) {
      const previous = new Map(
        existing
          .filter((edge) => edge.kind === 'reference' && edge.toId === item.id)
          .map((edge) => [edge.fromId, edge])
      );
      edges = existing.filter((edge) => edge.kind !== 'reference' || edge.toId !== item.id);
      for (const [order, fromId] of referenceIds.entries()) {
        if (
          fromId === item.id ||
          !previousItems.some((entry) => entry.id === fromId && entry.type === 'image')
        )
          throw new SvgStoreError('参考图片卡不存在或指向自身。', 400, 'INVALID_IMAGE_REFERENCE', {
            itemId: fromId,
          });
        edges.push({
          ...(previous.get(fromId) ?? { id: randomUUID(), fromId, toId: item.id }),
          kind: 'reference',
          order,
        });
      }
    }
    let edge: SvgCanvasEdge | undefined;
    if (linkFrom) {
      [edge] = normalizeEdges(
        [{ ...linkFrom, id: randomUUID(), toId: item.id }],
        current.nodes,
        items,
        current.groups ?? []
      );
      if (!edge) throw new SvgStoreError('连线起点不存在。', 404, 'EDGE_ENDPOINT_NOT_FOUND');
      edge =
        edges.find(
          ({ fromId, toId, kind }) =>
            kind !== 'reference' && fromId === edge!.fromId && toId === edge!.toId
        ) ?? edge;
      if (!edges.includes(edge)) edges = [...edges, edge];
    }
    const document = {
      ...current,
      items,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
      ...(edges !== existing
        ? {
            edges: normalizeEdges(edges, current.nodes, items, current.groups ?? []),
          }
        : {}),
    };
    if (bytes) {
      const folder = this.ensureDir(
        path.join(this.canvasRootAbsolute(true)!, current.id, 'images')
      );
      this.writeDocumentWithFiles(document, new Map([[path.join(folder, item.imagePath), bytes]]));
    } else {
      this.writeDocument(document);
    }
    return { document, item, ...(edge ? { edge } : {}) };
  }

  async saveCanvasImage(
    canvasId: string,
    options: { dataBase64: string; mimeType: string; name?: string }
  ) {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    return this.withCanvasLock(canonicalCanvasId, () => {
      this.readDocument(canonicalCanvasId, false);
      const { bytes, ext, mimeType, naturalWidth, naturalHeight, assetHash } =
        this.readImagePayload(options);
      const imagePath = `img_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}.${ext}`;
      const canvasRoot = this.canvasRootAbsolute(true)!;
      const imagesDir = this.ensureDir(path.join(canvasRoot, canonicalCanvasId, 'images'));
      this.atomicWrite(imagesDir, imagePath, bytes);
      return {
        imagePath,
        byteSize: bytes.length,
        mimeType,
        naturalWidth,
        naturalHeight,
        assetHash,
      };
    });
  }

  async replaceCanvasImage(
    canvasId: string,
    itemId: string,
    options: { dataBase64: string; mimeType: string; name?: string; expectedRevision?: number }
  ): Promise<{ document: SvgCanvasDocument; item: SvgImageItem; previousImagePath: string }> {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, options.expectedRevision);
      const prior = this.imageTarget(current, itemId, options);
      if (!prior.imagePath || (prior.status !== undefined && prior.status !== 'ready'))
        throw new SvgStoreError('只有已就绪的图片可以换图。', 409, 'IMAGE_REFERENCE_UNAVAILABLE');
      const { bytes, ext, naturalWidth, naturalHeight, assetHash } = this.readImagePayload(options);
      const item: SvgImageItem = {
        ...prior,
        imagePath: randomUUID() + '.' + ext,
        naturalWidth,
        naturalHeight,
        assetHash,
        status: 'ready',
        ...(options.name !== undefined ? { name: activityText(options.name, 64) } : {}),
      };
      if (prior.generation?.error) {
        item.generation = { ...prior.generation };
        delete item.generation.error;
      }
      return {
        ...this.commitImage(current, item, undefined, bytes),
        previousImagePath: prior.imagePath,
      };
    });
  }

  async saveImageArtifact(
    canvasId: string,
    options: { dataBase64: string; mimeType: string; kind: 'mask' | 'annotated' | 'outpaint' }
  ): Promise<ImageArtifactUploadResult> {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const { kind } = options;
      if (kind !== 'mask' && kind !== 'annotated' && kind !== 'outpaint')
        throw new SvgStoreError('图片附件类型无效。', 400, 'INVALID_ARGS');
      const { bytes, ext, mimeType, naturalWidth, naturalHeight, assetHash } =
        this.readImagePayload(options);
      const artifactId = kind + '_' + randomUUID().replace(/-/g, '') + '.' + ext;
      const folder = this.ensureDir(
        path.join(this.canvasRootAbsolute(true)!, current.id, 'image-artifacts')
      );
      this.atomicWrite(folder, artifactId, bytes);
      return {
        artifactId,
        mimeType,
        naturalWidth,
        naturalHeight,
        byteSize: bytes.length,
        sha256: assetHash,
      };
    });
  }

  async readImageArtifact(
    canvasId: string,
    artifactId: string
  ): Promise<{ content: Buffer; mimeType: string; filePath: string; sha256: string }> {
    return this.withCanvasRead(canvasId, (id) => {
      if (typeof artifactId !== 'string' || !IMAGE_ARTIFACT_ID_PATTERN.test(artifactId))
        throw new SvgStoreError('图片附件 ID 无效。', 400, 'UNSAFE_PATH');
      this.readDocument(id, false);
      const filePath = this.safeFile(
        `${this.canvasRootRelative}/${id}/image-artifacts/${artifactId}`
      );
      const { mimeType, content } = this.readStoredImage(filePath);
      const { assetHash } = this.validateImageBytes(content, mimeType);
      return { content, mimeType, filePath, sha256: assetHash };
    });
  }

  async readCanvasImage(canvasId: string, fileName: string) {
    return this.withCanvasRead(canvasId, (id) => this.readImageFile(id, fileName));
  }

  /** Check an If-None-Match validator without opening the image payload. */
  async statCanvasImage(canvasId: string, fileName: string) {
    return this.withCanvasRead(canvasId, (id) =>
      this.statImageFile(this.canvasImageFile(id, fileName))
    );
  }

  private readImageFile(canonicalCanvasId: string, fileName: string) {
    return this.readStoredImage(this.canvasImageFile(canonicalCanvasId, fileName));
  }

  private canvasImageFile(canonicalCanvasId: string, fileName: string) {
    if (typeof fileName !== 'string' || !SAFE_IMAGE_NAME_PATTERN.test(fileName)) {
      throw new SvgStoreError('图片文件名无效。', 400, 'UNSAFE_PATH');
    }
    return this.safeFile(`${this.canvasRootRelative}/${canonicalCanvasId}/images/${fileName}`);
  }

  private statImageFile(filePath: string) {
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_CANVAS_IMAGE_BYTES)
      throw new SvgStoreError('单张图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const mimeType = EXT_TO_IMAGE_MIME[ext];
    const version = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('-');
    return { mimeType, etag: `W/"${version}"`, filePath, byteSize: stat.size };
  }

  private readStoredImage(filePath: string) {
    return { ...this.statImageFile(filePath), content: fs.readFileSync(filePath) };
  }

  async copyCanvasImage(sourceCanvasId: string, targetCanvasId: string, imagePath: string) {
    const image = await this.readCanvasImage(sourceCanvasId, imagePath);
    const {
      imagePath: copiedPath,
      byteSize,
      naturalWidth,
      naturalHeight,
    } = await this.saveCanvasImage(targetCanvasId, {
      dataBase64: image.content.toString('base64'),
      mimeType: image.mimeType,
    });
    return {
      imagePath: copiedPath,
      naturalWidth,
      naturalHeight,
      byteSize,
    };
  }

  canvasImageInfo(canvasId: string, item: SvgImageItem) {
    if (!item.imagePath) return { ...item, filePath: null, byteSize: 0 };
    try {
      const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
      if (!SAFE_IMAGE_NAME_PATTERN.test(item.imagePath)) {
        throw new SvgStoreError('图片文件名无效。', 400, 'UNSAFE_PATH');
      }
      const filePath = this.safeFile(
        [this.canvasRootRelative, canonicalCanvasId, 'images', item.imagePath]
          .filter(Boolean)
          .join('/')
      );
      return { ...item, filePath, byteSize: fs.statSync(filePath).size };
    } catch (error) {
      if (!(error instanceof SvgStoreError) || error.status !== 404) throw error;
      return { ...item, filePath: null, byteSize: 0 };
    }
  }

  async addCanvasImage(
    canvasId: string,
    sourceFile: string,
    options: CanvasRevisionOptions & {
      name?: string;
      x?: number;
      y?: number;
    } = {}
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, options.expectedRevision);
      if ((current.items?.length ?? 0) >= MAX_SVG_CANVAS_ITEMS) {
        throw new SvgStoreError('画布对象数量已达上限。', 413, 'STORAGE_LIMIT');
      }
      const ext = path.extname(sourceFile).slice(1).toLowerCase();
      if (!hasOwn(EXT_TO_IMAGE_MIME, ext)) {
        throw new SvgStoreError('仅支持 PNG、JPG、WebP 或 GIF 图片。', 400, 'UNSUPPORTED_IMAGE');
      }
      const { bytes, naturalWidth, naturalHeight, assetHash } = this.readImagePayload({
        filePath: sourceFile,
        mimeType: EXT_TO_IMAGE_MIME[ext],
      });
      const id = randomUUID();
      const imagePath = id + '.' + ext;
      const scale = Math.min(1, 520 / Math.max(naturalWidth, naturalHeight));
      const width = Math.max(12, Math.round(naturalWidth * scale));
      const height = Math.max(12, Math.round(naturalHeight * scale));
      const position = this.nextNodePosition(current.nodes, width, height, options.x, options.y);
      const item: SvgImageItem = {
        id,
        type: 'image',
        imagePath,
        naturalWidth,
        naturalHeight,
        assetHash,
        ...position,
        width,
        height,
        name: sanitizeSvgTitle(options.name, path.basename(sourceFile)),
      };
      const { document } = this.commitImage(current, item, undefined, bytes);
      return { document, image: this.canvasImageInfo(current.id, item) };
    });
  }

  private canvasVideoFile(canonicalCanvasId: string, fileName: string): string {
    if (typeof fileName !== 'string' || !SAFE_VIDEO_NAME_PATTERN.test(fileName)) {
      throw new SvgStoreError('视频文件名无效。', 400, 'UNSAFE_PATH');
    }
    return this.safeFile(`${this.canvasRootRelative}/${canonicalCanvasId}/videos/${fileName}`);
  }

  private statVideoFile(filePath: string) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      throw new SvgStoreError('视频文件不存在。', 404, 'NOT_FOUND');
    }
    if (stat.size > MAX_VIDEO_BYTES) {
      throw new SvgStoreError('单个视频不能超过 120 MiB。', 413, 'VIDEO_TOO_LARGE');
    }
    const ext = path.extname(filePath).slice(1).toLowerCase();
    const mimeType = videoMimeForExt(ext);
    const version = [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('-');
    return { mimeType, etag: `W/"${version}"`, filePath, byteSize: stat.size };
  }

  async statCanvasVideo(canvasId: string, fileName: string) {
    return this.withCanvasRead(canvasId, (id) =>
      this.statVideoFile(this.canvasVideoFile(id, fileName))
    );
  }

  async readCanvasVideo(canvasId: string, fileName: string) {
    return this.withCanvasRead(canvasId, (id) => {
      const info = this.statVideoFile(this.canvasVideoFile(id, fileName));
      return { ...info, content: fs.readFileSync(info.filePath) };
    });
  }

  private validateCanvasVideoAsset(fileName: string, content: Buffer, mimeType: string) {
    const validated = validateVideoBytes(content, mimeType);
    if (validated.ext !== path.extname(fileName).slice(1).toLowerCase()) {
      throw new SvgStoreError('视频内容与文件扩展名不一致。', 400, 'INVALID_VIDEO');
    }
    return validated;
  }

  async copyCanvasVideo(sourceCanvasId: string, targetCanvasId: string, fileName: string) {
    const { content, mimeType } = await this.readCanvasVideo(sourceCanvasId, fileName);
    const { ext, assetHash } = this.validateCanvasVideoAsset(fileName, content, mimeType);
    const targetId = normalizeUuid(targetCanvasId, '画布标识');
    return this.withCanvasLock(targetId, () => {
      this.canvasFilePath(targetId);
      const folder = this.ensureDir(path.join(this.canvasRootAbsolute(true)!, targetId, 'videos'));
      const videoPath = randomUUID() + '.' + ext;
      this.atomicWrite(folder, videoPath, content);
      return { videoPath, assetHash };
    });
  }

  resolveProjectVideoPath(relativePath: string): string {
    if (!this.projectRoot) {
      throw new SvgStoreError('当前不是项目模式，无法读取项目视频素材。', 400, 'NOT_IN_PROJECT');
    }
    const clean = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean.startsWith('assets/video/') || clean.includes('..')) {
      throw new SvgStoreError('项目视频路径无效。', 400, 'UNSAFE_PATH');
    }
    const resolved = path.resolve(this.projectRoot, clean);
    const base = path.resolve(this.projectRoot, 'assets', 'video');
    if (resolved !== base && !resolved.startsWith(base + path.sep)) {
      throw new SvgStoreError('项目视频路径越界。', 400, 'UNSAFE_PATH');
    }
    return resolved;
  }

  private videoDimensionsForRatio(ratio?: string): { width: number; height: number } {
    const clean = (ratio || '16:9').trim();
    const m = clean.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/);
    if (m) {
      const rw = Number(m[1]);
      const rh = Number(m[2]);
      if (rw > 0 && rh > 0) {
        const scale = 420 / Math.max(rw, rh);
        return {
          width: Math.max(160, Math.round(rw * scale)),
          height: Math.max(120, Math.round(rh * scale)),
        };
      }
    }
    return { width: 420, height: 240 };
  }

  private commitVideo(
    current: SvgCanvasDocument,
    item: SvgVideoItem,
    bytes?: Buffer,
    referenceIds?: string[],
    linkFrom?: { fromId: string; fromSide?: SvgEdgeSide; toSide?: SvgEdgeSide; label?: string }
  ) {
    const previousItems = current.items ?? [];
    const exists = previousItems.some((entry) => entry.id === item.id);
    if (!exists && previousItems.length >= MAX_SVG_CANVAS_ITEMS) {
      throw new SvgStoreError('画布对象数量已达上限。', 413, 'STORAGE_LIMIT');
    }
    if (bytes && item.videoPath) {
      if (!/^[a-zA-Z0-9._-]+\.(mp4|webm|mov)$/i.test(item.videoPath)) {
        throw new SvgStoreError('视频文件名无效。', 400, 'UNSAFE_PATH');
      }
      const folder = this.ensureDir(
        path.join(this.canvasRootAbsolute(true)!, current.id, 'videos')
      );
      this.atomicWrite(folder, item.videoPath, bytes);
    }
    const items = exists
      ? previousItems.map((entry) => (entry.id === item.id ? item : entry))
      : [...previousItems, item];
    const existingEdges = current.edges ?? [];
    let edges = existingEdges;
    if (referenceIds && referenceIds.length > 0) {
      const prevMap = new Map(
        existingEdges
          .filter((e) => e.kind === 'reference' && e.toId === item.id)
          .map((e) => [e.fromId, e])
      );
      edges = existingEdges.filter((e) => e.kind !== 'reference' || e.toId !== item.id);
      referenceIds.forEach((fromId, order) => {
        if (fromId === item.id) return;
        if (!previousItems.some((e) => e.id === fromId && e.type === 'image')) return;
        edges.push({
          ...(prevMap.get(fromId) ?? { id: randomUUID(), fromId, toId: item.id }),
          kind: 'reference',
          order,
          label:
            referenceIds.length === 2
              ? order === 0
                ? '首帧'
                : '尾帧'
              : order === 0
                ? '首帧'
                : `参考${order + 1}`,
        });
      });
    }
    if (
      linkFrom?.fromId &&
      linkFrom.fromId !== item.id &&
      !edges.some((e) => e.fromId === linkFrom.fromId && e.toId === item.id)
    ) {
      edges = [
        ...edges,
        {
          id: randomUUID(),
          fromId: linkFrom.fromId,
          toId: item.id,
          ...(linkFrom.fromSide ? { fromSide: linkFrom.fromSide } : {}),
          ...(linkFrom.toSide ? { toSide: linkFrom.toSide } : {}),
          ...(linkFrom.label ? { label: linkFrom.label } : {}),
        },
      ];
    }
    const zOrder = exists ? current.zOrder : [...(current.zOrder ?? []), item.id];
    const document: SvgCanvasDocument = {
      ...current,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
      items,
      edges,
      zOrder,
    };
    this.writeDocument(document);
    return { document, item };
  }

  // Called under the canvas lock. A late reply may supply the missing remote handle,
  // but must not restart polling, change the card state or deliver a file.
  private keepStoppedVideo(
    current: SvgCanvasDocument,
    prior: SvgVideoItem,
    attemptId?: string,
    taskId?: string
  ) {
    const replaced = attemptId && prior.generation?.attemptId !== attemptId;
    if (replaced && (!taskId || prior.generation?.paidAttemptId !== attemptId)) {
      throw new SvgStoreError('视频任务 attemptId 不匹配，已拒绝覆盖。', 409, 'ATTEMPT_MISMATCH');
    }
    if (!replaced && !prior.generation?.stopWaiting && prior.status !== 'stopped') return;
    if (!taskId || prior.generation?.taskId) return { document: current, item: prior };
    return this.commitVideo(current, {
      ...prior,
      generation: { ...prior.generation, taskId },
      mutationRevision: current.revision + 1,
    });
  }

  async reserveVideo(
    canvasId: string,
    options: {
      name?: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      prompt?: string;
      provider?: SvgVideoProviderKind;
      mode?: SvgVideoMode;
      model?: string;
      durationSec?: number;
      ratio?: string;
      resolution?: string;
      requestId?: string;
      externalSource?: string;
      referenceItemIds?: string[];
      slotDraft?: SvgVideoSlotDraft;
      expectedRevision?: number;
    } = {}
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      if (options.provider === 'maker' && options.requestId) {
        const existing = current.items?.find(
          (item): item is SvgVideoItem =>
            item.type === 'video' &&
            item.generation?.provider === 'maker' &&
            item.generation.requestId === options.requestId
        );
        if (existing) return { document: current, item: existing, reused: true };
      }
      const merge = mergeTargetRevision(current, options.expectedRevision, 1);
      const now = new Date().toISOString();
      const refSnapshots: SvgVideoReferenceSnapshot[] = [];
      const refIds = (options.referenceItemIds ?? []).filter(Boolean);
      const mode: SvgVideoMode =
        options.mode ??
        (refIds.length === 0
          ? 'text_to_video'
          : refIds.length === 1
            ? 'first_frame'
            : refIds.length === 2
              ? 'first_last_frame'
              : 'multi_modal_reference');
      if (refIds.length > 0) {
        const snapped = this.snapshotReferences(current, refIds);
        snapped.forEach(({ snapshot }, idx) => {
          refSnapshots.push({
            itemId: snapshot.itemId,
            order: idx,
            role:
              mode === 'first_frame'
                ? 'first_frame'
                : mode === 'first_last_frame'
                  ? idx === 0
                    ? 'first_frame'
                    : 'last_frame'
                  : 'reference_image',
            imagePath: snapshot.imagePath ?? '',
            naturalWidth: snapshot.naturalWidth ?? 0,
            naturalHeight: snapshot.naturalHeight ?? 0,
            assetHash: snapshot.assetHash,
          });
        });
      }
      const dims = this.videoDimensionsForRatio(options.ratio);
      const w = options.width ? Math.max(160, Math.round(options.width)) : dims.width;
      const h = options.height ? Math.max(120, Math.round(options.height)) : dims.height;
      let defaultX = options.x;
      let defaultY = options.y;
      if (defaultX === undefined && refIds.length > 0) {
        const firstImg = current.items?.find((e) => e.id === refIds[0]);
        if (firstImg) {
          defaultX = Math.round(firstImg.x + firstImg.width + 64);
          defaultY = Math.round(firstImg.y);
        }
      }
      const pos = this.nextNodePosition(current.nodes, w, h, defaultX, defaultY);
      const item: SvgVideoItem = {
        id: randomUUID(),
        type: 'video',
        videoPath: '',
        name: sanitizeSvgTitle(options.name, 'AI 视频').slice(0, 64),
        x: pos.x,
        y: pos.y,
        width: w,
        height: h,
        naturalWidth: w,
        naturalHeight: h,
        durationSec: options.durationSec ?? 4,
        muted: false,
        loop: true,
        status: 'generating',
        generation: {
          prompt: options.prompt?.trim().slice(0, 2000),
          provider: options.provider ?? 'mcp',
          mode,
          ...(options.model ? { model: options.model } : {}),
          durationSec: options.durationSec ?? 4,
          ...(options.ratio ? { ratio: options.ratio } : {}),
          ...(options.resolution ? { resolution: options.resolution } : {}),
          ...(refSnapshots.length > 0
            ? { sourceItemId: refSnapshots[0].itemId, refs: refSnapshots }
            : {}),
          ...(options.requestId ? { requestId: options.requestId } : {}),
          ...(options.externalSource ? { externalSource: options.externalSource } : {}),
          attemptId: randomUUID(),
          executionState: options.provider === 'maker' ? 'queued' : 'pending',
          deliveryState: 'pending',
          startedAt: now,
          updatedAt: now,
        },
        ...(options.slotDraft ? { slotDraft: options.slotDraft } : {}),
        mutationRevision: current.revision + 1,
      };
      return {
        ...this.commitVideo(current, item, undefined, refIds),
        reused: false,
        ...merge,
      };
    });
  }

  async pushVideo(
    canvasId: string,
    options: {
      itemId?: string;
      attemptId?: string;
      taskId?: string;
      recoverStoppedRevision?: number;
      /** Set by interactive uploads and CLI push, never by automatic job delivery. */
      manualUpload?: boolean;
      bytes?: Buffer;
      dataBase64?: string;
      filePath?: string;
      mimeType?: string;
      name?: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      naturalWidth?: number;
      naturalHeight?: number;
      durationSec?: number;
      provider?: SvgVideoProviderKind;
      externalSource?: string;
      prompt?: string;
      referenceItemIds?: string[];
      expectedRevision?: number;
      allowLocked?: boolean;
    }
  ) {
    const validated = options.bytes
      ? validateVideoBytes(options.bytes, options.mimeType)
      : options.dataBase64
        ? decodeVideoBase64(options.dataBase64, options.mimeType)
        : options.filePath
          ? validateVideoBytes(fs.readFileSync(options.filePath), options.mimeType)
          : (() => {
              throw new SvgStoreError(
                '缺少视频数据（需要 filePath、dataBase64 或 bytes）。',
                400,
                'INVALID_ARGS'
              );
            })();

    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const priorRaw = options.itemId
        ? current.items?.find((e) => e.id === options.itemId)
        : undefined;
      if (options.itemId && priorRaw?.type !== 'video') {
        throw new SvgStoreError('目标视频卡不存在。', 404, 'NOT_FOUND');
      }
      const prior = priorRaw?.type === 'video' ? priorRaw : undefined;
      if (prior?.locked && !options.allowLocked) {
        throw new SvgStoreError('视频卡已锁定，请先解锁后再修改。', 409, 'ITEM_LOCKED');
      }
      const merge = mergeTargetRevision(
        current,
        options.expectedRevision,
        prior ? prior.mutationRevision : 1
      );
      if (prior) {
        const stopped = this.keepStoppedVideo(current, prior, options.attemptId, options.taskId);
        if (stopped && !options.manualUpload) {
          if (options.recoverStoppedRevision === undefined) return stopped;
          if (options.recoverStoppedRevision !== prior.mutationRevision) {
            throw new SvgStoreError('视频卡已变化，请重新查询。', 409, 'REVISION_CONFLICT');
          }
        }
      }
      const videoPath = `${randomUUID()}.${validated.ext}`;
      const now = new Date().toISOString();
      const natW = Math.max(160, Math.round(options.naturalWidth ?? prior?.naturalWidth ?? 640));
      const natH = Math.max(120, Math.round(options.naturalHeight ?? prior?.naturalHeight ?? 360));
      const scale = Math.min(1, 460 / Math.max(natW, natH));
      const cardW = prior ? prior.width : Math.max(160, Math.round(options.width ?? natW * scale));
      const cardH = prior
        ? prior.height
        : Math.max(120, Math.round(options.height ?? natH * scale));
      const pos = prior
        ? { x: prior.x, y: prior.y }
        : this.nextNodePosition(current.nodes, cardW, cardH, options.x, options.y);

      const nextGen: SvgVideoGenerationMeta | undefined =
        prior?.generation || options.provider || options.prompt || options.externalSource
          ? {
              ...(prior?.generation ?? {}),
              ...(options.taskId ? { taskId: options.taskId } : {}),
              ...(options.provider ? { provider: options.provider } : {}),
              ...(options.externalSource ? { externalSource: options.externalSource } : {}),
              ...(options.prompt ? { prompt: options.prompt.slice(0, 2000) } : {}),
              executionState: 'succeeded',
              deliveryState: 'delivered',
              remoteStatus: 'succeeded',
              recoverable: false,
              updatedAt: now,
            }
          : undefined;
      if (nextGen) {
        if (prior && options.manualUpload && prior.generation?.attemptId) {
          // Invalidate replies still in flight, including failures and progress updates.
          nextGen.attemptId = randomUUID();
          if (prior.generation.provider === 'maker') {
            nextGen.paidAttemptId = prior.generation.paidAttemptId ?? prior.generation.attemptId;
            nextGen.provider = 'maker';
          }
        }
        if (!options.manualUpload) delete nextGen.paidAttemptId;
        delete nextGen.error;
        delete nextGen.stopWaiting;
      }

      const item: SvgVideoItem = {
        ...(prior ?? {
          id: randomUUID(),
          type: 'video' as const,
          x: pos.x,
          y: pos.y,
          width: cardW,
          height: cardH,
          muted: false,
          loop: true,
        }),
        name: sanitizeSvgTitle(
          options.name,
          prior?.name ||
            (options.filePath
              ? path.basename(options.filePath, path.extname(options.filePath))
              : '视频素材')
        ).slice(0, 64),
        videoPath,
        naturalWidth: natW,
        naturalHeight: natH,
        ...(options.durationSec !== undefined
          ? { durationSec: options.durationSec }
          : prior?.durationSec !== undefined
            ? { durationSec: prior.durationSec }
            : {}),
        assetHash: validated.assetHash,
        status: 'ready',
        ...(nextGen ? { generation: nextGen } : {}),
        mutationRevision: current.revision + 1,
      };
      return {
        ...this.commitVideo(current, item, validated.bytes, options.referenceItemIds),
        ...merge,
      };
    });
  }

  async updateVideoGeneration(
    canvasId: string,
    itemId: string,
    patch: Partial<SvgVideoGenerationMeta> & {
      status?: 'ready' | 'generating' | 'failed' | 'stopped';
      allowLocked?: boolean;
    }
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const prior = current.items?.find((e) => e.id === itemId);
      if (prior?.type !== 'video') {
        throw new SvgStoreError('目标视频卡不存在。', 404, 'NOT_FOUND');
      }
      const stopped = this.keepStoppedVideo(current, prior, patch.attemptId, patch.taskId);
      if (stopped) return stopped;
      const { status, allowLocked: _allowLocked, ...genPatch } = patch;
      const item: SvgVideoItem = {
        ...prior,
        ...(status ? { status } : {}),
        generation: {
          ...(prior.generation ?? {}),
          ...genPatch,
          updatedAt: new Date().toISOString(),
        },
        mutationRevision: current.revision + 1,
      };
      return this.commitVideo(current, item);
    });
  }

  async failVideo(
    canvasId: string,
    itemId: string,
    errorMessage: string,
    options: {
      attemptId?: string;
      expectedRevision?: number;
      executionState?: SvgVideoExecutionState;
      remoteStatus?: 'pending' | 'succeeded' | 'failed';
      taskId?: string;
      allowLocked?: boolean;
    } = {}
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const prior = current.items?.find((e) => e.id === itemId);
      if (prior?.type !== 'video') {
        throw new SvgStoreError('目标视频卡不存在。', 404, 'NOT_FOUND');
      }
      if (prior.locked && !options.allowLocked) {
        throw new SvgStoreError('视频卡已锁定。', 409, 'ITEM_LOCKED');
      }
      const stopped = this.keepStoppedVideo(current, prior, options.attemptId, options.taskId);
      if (stopped) return stopped;
      const merge = mergeTargetRevision(current, options.expectedRevision, 1);
      const item: SvgVideoItem = {
        ...prior,
        status: 'failed',
        generation: {
          ...(prior.generation ?? {}),
          ...(options.taskId ? { taskId: options.taskId } : {}),
          ...(options.remoteStatus ? { remoteStatus: options.remoteStatus } : {}),
          executionState: options.executionState ?? 'failed',
          error: activityText(errorMessage, 500) ?? '视频生成未完成。',
          updatedAt: new Date().toISOString(),
        },
        mutationRevision: current.revision + 1,
      };
      return { ...this.commitVideo(current, item), ...merge };
    });
  }

  async cancelVideo(
    canvasId: string,
    itemId: string,
    options: {
      attemptId?: string;
      expectedRevision?: number;
      preserveSlot?: boolean;
    } = {}
  ) {
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      const prior = current.items?.find((e) => e.id === itemId);
      if (prior?.type !== 'video') {
        throw new SvgStoreError('目标视频卡不存在。', 404, 'NOT_FOUND');
      }
      const merge = mergeTargetRevision(current, options.expectedRevision, 1);
      const hasPaidTask = Boolean(
        prior.generation?.taskId ||
          prior.generation?.provider === 'maker' ||
          prior.videoPath ||
          options.preserveSlot
      );
      if (hasPaidTask) {
        const item: SvgVideoItem = {
          ...prior,
          status: 'stopped',
          generation: {
            ...(prior.generation ?? {}),
            stopWaiting: true,
            executionState: prior.generation?.executionState === 'unknown' ? 'unknown' : 'stopped',
            updatedAt: new Date().toISOString(),
          },
          mutationRevision: current.revision + 1,
        };
        return { ...this.commitVideo(current, item), ...merge };
      }
      const document: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        items: current.items?.filter((entry) => entry.id !== prior.id),
        edges: current.edges?.filter((edge) => edge.fromId !== prior.id && edge.toId !== prior.id),
        zOrder: current.zOrder?.filter((id) => id !== prior.id),
      };
      this.writeDocument(document);
      return { document, removedItemId: prior.id, ...merge };
    });
  }

  async readArtboardSvg(
    canvasId: string,
    nodeId: string
  ): Promise<{ content: Buffer; file: string; etag: string; contentHash: string }> {
    const { content, file, node } = await this.readNodeSvgSnapshot(canvasId, nodeId);
    return { content, file, etag: `"${node.contentHash}"`, contentHash: node.contentHash };
  }

  async snapshotDiff(canvasId: string, nodeId: string, options: SnapshotDiffOptions = {}) {
    const timesMs = snapshotDiffFrames(options.timesMs);
    const crop = snapshotDiffCrop(options.crop);
    const cellWidth = options.width ?? 320;
    const ids = [nodeId, ...(options.compareNodeId ? [options.compareNodeId] : [])].map((id) =>
      normalizeUuid(id, '画板标识')
    );
    if (!Number.isInteger(cellWidth) || cellWidth < 1 || cellWidth > 2048) {
      throw new SvgStoreError('width 必须为 1 至 2048 的整数。', 400, 'INVALID_ARGS');
    }
    let outputPath: string | undefined;
    if (options.outputPath) {
      const requested = path.resolve(this.projectRoot ?? process.cwd(), options.outputPath);
      const parent = path.dirname(requested);
      if (!fs.statSync(parent, { throwIfNoEntry: false })?.isDirectory()) {
        throw new SvgStoreError('PNG 输出目录不存在。', 400, 'INVALID_ARGS');
      }
      const realParent = fs.realpathSync.native(parent);
      const tempRoot = fs.realpathSync.native(os.tmpdir());
      if (
        !/\.png$/i.test(requested) ||
        !(
          inside(tempRoot, realParent) ||
          (this.projectRoot && inside(this.projectRoot, realParent))
        )
      ) {
        throw new SvgStoreError(
          'output_path 必须是项目或系统临时目录中的 PNG 路径。',
          400,
          'UNSAFE_PATH'
        );
      }
      outputPath = path.join(realParent, path.basename(requested));
      if (storedStat(outputPath)) {
        throw new SvgStoreError('PNG 输出路径已存在。', 409, 'OUTPUT_EXISTS');
      }
    }
    const { document, sources } = await this.withDocumentSnapshot(canvasId, (document) => ({
      document,
      sources: ids.map((id) => {
        const node = document.nodes.find((candidate) => candidate.id === id);
        if (!node || node.generationPending) {
          throw new SvgStoreError('SVG 画板不存在或尚未生成。', 404, 'NOT_FOUND', { nodeId: id });
        }
        const { content } = this.readVerifiedSvg(node.svgPath, node.contentHash, node.byteSize);
        return { node, source: content.toString('utf8') };
      }),
    }));
    const primary = sources[0].node.viewBox;
    const cellHeight = Math.max(
      1,
      Math.round((cellWidth * (primary.height * crop.height)) / (primary.width * crop.width))
    );
    const width = cellWidth * timesMs.length;
    const height = cellHeight * sources.length;
    if (height > 8192 || width * height > 16 * 1024 * 1024) {
      throw new SvgStoreError('PNG 拼图超过渲染尺寸限制，请缩小单格宽度。', 400, 'INVALID_ARGS');
    }
    const sheet: SnapshotRaster = { width, height, data: Buffer.alloc(width * height * 4) };
    for (const [row, { node, source }] of sources.entries()) {
      const { width: svgWidth, height: svgHeight } = node.viewBox;
      const ratio = (svgWidth * crop.width) / (svgHeight * crop.height);
      const fittedWidth = Math.min(cellWidth, cellHeight * ratio);
      const scale = Math.min(
        fittedWidth / (svgWidth * crop.width),
        4096 / Math.max(svgWidth, svgHeight),
        Math.sqrt((8 * 1024 * 1024) / (svgWidth * svgHeight))
      );
      const rasterWidth = Math.max(1, Math.round(svgWidth * scale));
      const rasterHeight = Math.max(1, Math.round(svgHeight * scale));
      const frames = await withTransparentSvgFrames(
        source,
        node.spec,
        rasterWidth,
        rasterHeight,
        (render) => render(timesMs)
      );
      for (const [col, frame] of frames.entries()) {
        blitSnapshotCell(sheet, snapshotPng.sync.read(frame), crop, {
          x: col * cellWidth,
          y: row * cellHeight,
          width: cellWidth,
          height: cellHeight,
        });
      }
    }
    const png = snapshotPng.sync.write(sheet);
    if (options.pushAsImageCard) this.validateImageBytes(png, 'image/png');
    const tempDirectory = outputPath
      ? undefined
      : fs.mkdtempSync(path.join(os.tmpdir(), 'maker-svg-snapshot-'));
    const output = outputPath ?? path.join(tempDirectory!, 'snapshot.png');
    try {
      fs.writeFileSync(output, png, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if (tempDirectory) fs.rmdirSync(tempDirectory);
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new SvgStoreError('PNG 输出路径已存在。', 409, 'OUTPUT_EXISTS');
      }
      throw error;
    }
    const written = fs.statSync(output);
    const card = options.pushAsImageCard
      ? await this.pushImage(document.id, {
          dataBase64: png.toString('base64'),
          mimeType: 'image/png',
          name: sources.map(({ node }) => node.title).join(' / '),
        }).catch((error) => {
          const current = storedStat(output);
          if (current && sameFileVersion(written, current)) fs.unlinkSync(output);
          if (tempDirectory && fs.readdirSync(tempDirectory).length === 0)
            fs.rmdirSync(tempDirectory);
          throw error;
        })
      : undefined;
    return {
      canvasId: document.id,
      nodeId: ids[0],
      ...(ids[1] ? { compareNodeId: ids[1] } : {}),
      sourceRevision: document.revision,
      timesMs,
      crop,
      width,
      height,
      cellWidth,
      cellHeight,
      outputPath: output,
      ...(card ? { item: card.item, revision: card.document.revision } : {}),
    };
  }

  async readNodeMetaSnapshot(canvasId: string, nodeId: string) {
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    return this.withDocumentSnapshot(
      canvasId,
      (document) => {
        const node = document.nodes.find((item) => item.id === canonicalNodeId);
        if (!node) {
          throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
        }
        const file = this.safeFile(node.svgPath);
        return { document, node, file };
      },
      false,
      true
    );
  }

  async readNodeSvgSnapshot(canvasId: string, nodeId: string) {
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    const { document, nodes } = await this.readNodeSvgSnapshots(canvasId, [canonicalNodeId]);
    const snapshot = nodes.get(canonicalNodeId);
    if (!snapshot) throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
    return { document, ...snapshot };
  }

  /** Read the requested boards from one committed canvas revision. */
  async readNodeSvgSnapshots(canvasId: string, nodeIds: readonly string[], maxSvgBytes?: number) {
    const ids = new Set(nodeIds.map((id) => id.toLowerCase()));
    return this.withDocumentSnapshot(
      canvasId,
      (document) => {
        const selected = document.nodes.filter((node) => ids.has(node.id));
        if (
          maxSvgBytes !== undefined &&
          selected.reduce((sum, node) => sum + node.byteSize, 0) > maxSvgBytes
        ) {
          throw new SvgStoreError(
            '画板与 extraFiles 的文本总量不能超过 10 MiB。',
            413,
            'STORAGE_LIMIT'
          );
        }
        const nodes = new Map<string, { node: SvgArtboardNode; content: Buffer; file: string }>();
        for (const node of selected) {
          const { file, content } = this.readVerifiedSvg(
            node.svgPath,
            node.contentHash,
            node.byteSize
          );
          nodes.set(node.id, { node, content, file });
        }
        return { document, nodes };
      },
      false,
      true
    );
  }

  async inspectNodeSnapshot(canvasId: string, nodeId: string) {
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    return this.withDocumentSnapshot(
      canvasId,
      (document) => {
        const node = document.nodes.find((item) => item.id === canonicalNodeId);
        if (!node) {
          throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
        }
        const { file, content } = this.readVerifiedSvg(
          node.svgPath,
          node.contentHash,
          node.byteSize
        );
        const structure = this.inspectVerifiedSvg(file, content, node.contentHash);
        return { document, node, content, file, structure };
      },
      false,
      true
    );
  }

  async inspectArtboardGeometry(
    canvasId: string,
    nodeId: string,
    options: SvgGeometryOptions = {}
  ) {
    const { document, node, content } = await this.readNodeSvgSnapshot(canvasId, nodeId);
    return {
      document,
      node,
      geometry: inspectSvgGeometryAnchors(content.toString('utf8'), options),
    };
  }

  async readArtboardInline(canvasId: string, nodeId: string): Promise<ArtboardInlinePayload> {
    const { node, content, file, structure } = await this.inspectNodeSnapshot(canvasId, nodeId);
    const info = applySvgSpec(
      structure,
      this.declaredSpec(node.spec, node.assembly),
      node.assembly?.parts.length
    );
    const { spec: effectiveSpec, capabilities } = info;
    const specHash = effectiveSpec
      ? createHash('sha256')
          .update(JSON.stringify(effectiveSpec), 'utf8')
          .digest('hex')
          .slice(0, 12)
      : 'none';
    const inlineKey = `${file}:${node.id}:${info.contentHash}`;
    let svg = inlineSvgCache.get(inlineKey)?.svg;
    if (svg === undefined) {
      svg = sanitizeAndScopeSvg(content.toString('utf8'), node.id);
      lruSet(inlineSvgCache, inlineKey, { file, svg }, MAX_CACHED_INLINE_SVGS);
    }
    return {
      id: node.id,
      contentHash: info.contentHash,
      etag: `"inline-${info.contentHash}-${specHash}"`,
      svg,
      viewBox: info.viewBox,
      layers: info.layers,
      capabilities,
      qa: info.qa,
      ...(effectiveSpec ? { spec: effectiveSpec } : {}),
    };
  }

  async listProjectSvgs(): Promise<ProjectSvgEntry[]> {
    if (this.mode !== 'project') return [];
    this.assertStorageShape();
    const assetsRoot = path.join(this.root, 'assets');
    if (!fs.existsSync(assetsRoot) || fs.lstatSync(assetsRoot).isSymbolicLink()) return [];
    const realAssets = fs.realpathSync(assetsRoot);
    if (!inside(this.root, realAssets) || !fs.statSync(realAssets).isDirectory()) return [];

    const results: ProjectSvgEntry[] = [];
    const walk = (dir: string, depth: number) => {
      if (depth > MAX_SCAN_DEPTH || results.length >= MAX_PROJECT_SVGS) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (results.length >= MAX_PROJECT_SVGS) return;
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, depth + 1);
          continue;
        }
        if (!entry.isFile() || !/\.svg$/i.test(entry.name)) continue;
        try {
          const stat = fs.statSync(full);
          if (stat.size > MAX_SVG_BYTES) continue;
          const rel = normalizePosixRelative(path.relative(this.root, full));
          results.push({
            path: rel,
            name: entry.name,
            byteSize: stat.size,
            updatedAt: stat.mtime.toISOString(),
          });
        } catch {
          /* Ignore unreadable files */
        }
      }
    };
    walk(realAssets, 0);
    return results.sort((a, b) => a.path.localeCompare(b.path));
  }

  async bakeArtboard(canvasId: string, nodeId: string, options: BakeSvgOptions) {
    const { content, node } = await this.inspectNodeSnapshot(canvasId, nodeId);
    return bakeSvgArtboard(content.toString('utf8'), node.spec, options);
  }

  async exportArtboardUrhoXSprite(
    canvasId: string,
    nodeId: string,
    options: UrhoXSpriteExportOptions &
      CanvasRevisionOptions & {
        targetDir: string;
        overwrite?: boolean;
      }
  ) {
    if (!this.projectRoot)
      throw new SvgStoreError('当前未绑定游戏项目，无法交付精灵表。', 400, 'NO_PROJECT');
    const { content, node, document } = await this.inspectNodeSnapshot(canvasId, nodeId);
    checkRevision(document, options.expectedRevision);
    if (node.generationPending) throw new SvgStoreError('请先完成画板生成。', 409, 'ARTBOARD_BUSY');
    return exportUrhoXSpriteSheet(content.toString('utf8'), node.spec, {
      ...options,
      projectRoot: this.projectRoot,
    });
  }

  async deliverArtboard(
    canvasId: string,
    nodeId: string,
    options: CanvasRevisionOptions & {
      targetPath?: string;
      overwrite?: boolean;
      profile?: 'raw' | BakeSvgOptions['profile'];
      segmentId?: string;
    } = {}
  ) {
    if (this.mode !== 'project') {
      throw new SvgStoreError('当前未绑定游戏项目，无法交付到 assets/svg/。', 400, 'NO_PROJECT');
    }
    return this.withCanvasLock(canvasId, () => {
      canvasId = normalizeUuid(canvasId, '画布标识');
      nodeId = normalizeUuid(nodeId, '画板标识');

      const current = this.readDocument(canvasId, false);
      checkRevision(current, options?.expectedRevision);
      const index = current.nodes.findIndex((item) => item.id === nodeId);
      if (index < 0) {
        throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
      }
      const node = current.nodes[index];
      const source = this.readVerifiedSvg(node.svgPath, node.contentHash, node.byteSize).content;
      const raw = source.toString('utf8');
      const baked =
        options.profile && options.profile !== 'raw'
          ? bakeSvgArtboard(raw, node.spec, {
              profile: options.profile,
              segmentId: options.segmentId,
            })
          : undefined;
      if (baked?.diagnostics.some(({ severity }) => severity === 'error'))
        throw new SvgStoreError(
          '此画板超出 UrhoX 静态 SVG 范围，请使用精灵表。',
          422,
          'URHOX_SVG_UNSUPPORTED',
          {
            diagnostics: baked.diagnostics,
            bakedProfile: baked.metadata.profile,
            metadata: baked.metadata,
          }
        );
      const content = baked ? Buffer.from(baked.svg, 'utf8') : source;
      if (!baked) inspectSvgStructure(raw);

      const requested = options.targetPath?.trim()
        ? options.targetPath
        : `assets/svg/${slugifyFileName(node.title)}.svg`;
      const assetPath = this.validateAssetSvgRelative(requested);
      const fullTarget = path.join(this.root, ...assetPath.split('/'));
      if (fs.existsSync(fullTarget)) {
        if (fs.lstatSync(fullTarget).isSymbolicLink()) {
          throw new SvgStoreError('目标路径不能是符号链接。', 400, 'UNSAFE_PATH');
        }
        if (!options.overwrite) {
          throw new SvgStoreError(
            `目标文件 ${assetPath} 已存在，确认覆盖后可继续交付。`,
            409,
            'TARGET_EXISTS'
          );
        }
      }
      this.ensureDir(path.dirname(fullTarget));

      const updatedNode: SvgArtboardNode = {
        ...node,
        deliveredAssetPath: assetPath,
      };
      const nextNodes = current.nodes.slice();
      nextNodes[index] = updatedNode;
      const updatedDoc: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: nextNodes,
      };
      stampArtboardActivity(updatedNode, updatedDoc, {
        kind: 'deliver',
        label: '已交付 · ' + assetPath,
        status: 'done',
        detail: assetPath,
      });
      // Project assets are outside the canvas recovery journal's scope.
      const previous = storedStat(fullTarget);
      if (previous && !previous.isFile()) {
        throw new SvgStoreError('交付目标必须是普通文件。', 400, 'UNSAFE_PATH');
      }
      const previousBytes = previous ? fs.readFileSync(fullTarget) : undefined;
      const targetDir = path.dirname(fullTarget);
      const targetName = path.basename(fullTarget);
      this.atomicWrite(targetDir, targetName, content);
      try {
        this.writeDocument(updatedDoc);
      } catch (error) {
        if (previousBytes) this.atomicWrite(targetDir, targetName, previousBytes);
        else fs.rmSync(fullTarget, { force: true });
        throw error;
      }
      return {
        document: updatedDoc,
        node: updatedNode,
        assetPath,
        ...(baked
          ? {
              diagnostics: baked.diagnostics,
              bakedProfile: baked.metadata.profile,
              metadata: baked.metadata,
            }
          : {}),
      };
    });
  }
}
