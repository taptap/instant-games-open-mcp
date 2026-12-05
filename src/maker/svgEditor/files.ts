import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { readImageDimensions } from '../canvas/imageDimensions.js';
import { GitCommandError, runGit } from '../git/exec.js';
import {
  composeAssemblySvg,
  mergeAssemblySpecs,
  validateAssemblyConfig,
  type ResolvedAssemblyPart,
} from './compose.js';
import { validateSvgAssetSpec, type SvgAssetSpec } from './controls.js';
import { normalizeSandboxSpec } from './sandbox.js';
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
  SVG_ARROW_STYLES,
  SVG_EDGE_SIDES,
  SVG_CANVAS_JSON_LIMIT,
  SVG_CANVAS_SCHEMA,
  SvgStoreError,
  type ProjectSvgEntry,
  type SvgArtboardNode,
  type SvgAssemblyConfig,
  type SvgCanvasCamera,
  type SvgCanvasDocument,
  type SvgCanvasEdge,
  type SvgEdgeSide,
  type SvgCanvasSelectionState,
  type SvgWorldRect,
  type SvgCanvasGroup,
  type SvgCanvasItem,
  type SvgImageItem,
  type SvgSandboxItem,
  type SvgCanvasSummary,
  type SvgCapabilities,
  type SvgLayerSummary,
  type SvgQaSummary,
  type SvgViewBox,
} from './model.js';
import {
  applySvgSpec,
  inspectSvgStructure,
  createBlankSvgContent,
  inspectSvgContent,
  MAX_SVG_BYTES,
  sanitizeAndScopeSvg,
  patchSvgLayer,
  type SvgLayerPatch,
  type ParsedSvgInfo,
} from './svgInfo.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_SCAN_DEPTH = 8;
const MAX_PROJECT_SVGS = 500;
const MIN_COORD = -100_000;
const MAX_COORD = 100_000;
const MIN_SIZE = 32;
const MAX_SIZE = 8192;
const canvasWriteQueues = new Map<string, Promise<unknown>>();
const MAX_CACHED_SVGS = 128;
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

interface CanvasRevisionOptions {
  expectedRevision?: number;
}

interface CanvasTransactionEntry {
  subdir: 'svgs' | 'undo';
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

class CanvasSnapshotMismatch extends SvgStoreError {
  constructor() {
    super('SVG 文件与画布记录不一致。', 409, 'SVG_CONTENT_MISMATCH');
  }
}

interface UpdateArtboardOptions extends CanvasRevisionOptions {
  content?: string;
  title?: string;
  spec?: unknown;
  companionSpec?: boolean;
  locked?: boolean;
  force?: boolean;
  preflight?: SvgPreflight;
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
  return JSON.stringify(priorRest) !== JSON.stringify(nextRest);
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
  items: SvgCanvasItem[]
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
  const endpoints = new Set([...nodes, ...items].map(({ id }) => id));
  const pairs = new Set<string>();
  const ids = new Set<string>();
  const edges: SvgCanvasEdge[] = [];
  for (const value of raw) {
    const edge = asRecord(value);
    const { id, fromId: rawFromId, toId: rawToId, label } = edge ?? {};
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
    const trimmedLabel = label?.trim().slice(0, 80);
    const pair = JSON.stringify([fromId, toId]);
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

const ITEM_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_IMAGE_NAME_PATTERN = /^[a-zA-Z0-9_-]{4,64}\.(png|jpg|jpeg|webp|gif)$/i;
const SAFE_COLOR_PATTERN = /^#[0-9a-fA-F]{3,8}$|^rgba?\([0-9.,\s%]+\)$/;
const MAX_CANVAS_IMAGE_BYTES = 12 * 1024 * 1024;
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

function imageDimensions(
  file: string,
  content: Buffer
): { naturalWidth: number; naturalHeight: number } | undefined {
  const gif = content.toString('ascii', 0, 6);
  const dimensions =
    content.length >= 10 && (gif === 'GIF87a' || gif === 'GIF89a')
      ? { width: content.readUInt16LE(6), height: content.readUInt16LE(8) }
      : readImageDimensions(file);
  return dimensions?.width && dimensions.height
    ? { naturalWidth: dimensions.width, naturalHeight: dimensions.height }
    : undefined;
}

function normalizeCanvasGroups(raw: unknown): SvgCanvasGroup[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SvgCanvasGroup[] = [];
  for (const entry of raw) {
    if (out.length >= 64) break;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const g = entry as Record<string, unknown>;
    const id = typeof g.id === 'string' ? g.id.trim() : '';
    if (!ITEM_ID_PATTERN.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: sanitizeSvgTitle(g.name, `分组 ${out.length + 1}`).slice(0, 64),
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
      out.push({
        id,
        type: 'stamp',
        x,
        y,
        width: Math.max(64, width),
        height: Math.max(28, height),
        stampId,
        label,
        rotation: clampNum(item.rotation, -45, 45, -4),
        ...(color ? { color } : {}),
        ...groupProp,
      });
    } else if (item.type === 'image') {
      const imagePath = typeof item.imagePath === 'string' ? item.imagePath.trim() : '';
      if (!SAFE_IMAGE_NAME_PATTERN.test(imagePath)) continue;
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
        ...(name ? { name } : {}),
        naturalWidth,
        naturalHeight,
        ...(opacity < 1 ? { opacity } : {}),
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
    refreshSvgMeta = false
  ): Promise<T> {
    return this.withCanvasRead(canvasId, (id, optimistic) => {
      const file = this.canvasFilePath(id);
      const raw = fs.readFileSync(file, 'utf8');
      const document = this.parseDocument(raw, id, refreshSvgMeta, optimistic);
      const result = read(document, optimistic);
      if (optimistic && fs.readFileSync(file, 'utf8') !== raw) throw new CanvasSnapshotMismatch();
      return result;
    });
  }

  private readVerifiedSvg(svgPath: string, contentHash: string, byteSize: number) {
    const file = this.safeFile(svgPath);
    if (fs.statSync(file).size > MAX_SVG_BYTES) {
      throw new SvgStoreError('SVG 文件超过 5 MiB 限制。', 413, 'STORAGE_LIMIT');
    }
    const content = fs.readFileSync(file);
    if (
      content.length !== byteSize ||
      createHash('sha256').update(content).digest('hex') !== contentHash
    ) {
      throw new CanvasSnapshotMismatch();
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

  private expectedSvgRelativePattern(canvasId: string): RegExp {
    const prefix = this.canvasRootRelative
      ? `${this.canvasRootRelative.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`
      : '';
    return new RegExp(
      `^${prefix}${canvasId}/svgs/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\\.svg$`,
      'i'
    );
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
        if (!prefix && entry.name === 'manifest.json') continue;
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

  private writePluginBundle(folder: string, bundle: PluginBundle): void {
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
      if (current) fs.renameSync(target, backup);
      try {
        fs.renameSync(staging, target);
      } catch (error) {
        if (current) fs.renameSync(backup, target);
        throw error;
      }
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
    if (current) fs.rmSync(backup, { recursive: true, force: true });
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
    svgInfoCache.delete(finalPath);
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
        (entry?.subdir !== 'svgs' && entry?.subdir !== 'undo') ||
        typeof entry.fileName !== 'string' ||
        entry.fileName.length !== 40 ||
        !entry.fileName.endsWith('.svg') ||
        entry.fileName !== entry.fileName.toLowerCase() ||
        !UUID_PATTERN.test(entry.fileName.slice(0, -4)) ||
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
        svgInfoCache.delete(target.file);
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
    const svgPattern = this.expectedSvgRelativePattern(canonicalCanvasId);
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
      if (
        !svgPattern.test(rawSvgPath) ||
        rawSvgPath.toLowerCase() !== expectedSvgPath.toLowerCase()
      )
        continue;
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
    const edges = normalizeEdges(obj.edges, nodes, items);
    const zOrder = normalizeZOrder(obj.zOrder, nodes, items);

    return {
      schema: SVG_CANVAS_SCHEMA,
      id: canonicalCanvasId,
      title,
      revision,
      updatedAt,
      camera,
      nodes,
      ...(items.length > 0 ? { items } : {}),
      ...(groups.length > 0 ? { groups } : {}),
      ...(obj.edges !== undefined ? { edges } : {}),
      ...(zOrder && zOrder.length > 0 ? { zOrder } : {}),
    };
  }

  private documentBytes(document: SvgCanvasDocument): Buffer {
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
        (subdir !== 'svgs' && subdir !== 'undo') ||
        fileName?.length !== 40 ||
        !fileName.endsWith('.svg') ||
        fileName !== fileName.toLowerCase() ||
        !UUID_PATTERN.test(fileName.slice(0, -4))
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
    existing: SvgArtboardNode[],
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

  async get(canvasId: string): Promise<SvgCanvasDocument> {
    return this.withDocumentSnapshot(canvasId, (document) => document, true);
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
      const [edge] = normalizeEdges(
        [{ ...input, id: randomUUID() }],
        current.nodes,
        current.items ?? []
      );
      if (!edge) throw new SvgStoreError('连线端点不存在。', 404, 'EDGE_ENDPOINT_NOT_FOUND');
      const edges = current.edges ?? [];
      const existing = edges.find((item) => item.fromId === edge.fromId && item.toId === edge.toId);
      if (existing) return { document: current, edge: existing };
      const checked = normalizeEdges([...edges, edge], current.nodes, current.items ?? []);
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
      const endpoints = new Set([...current.nodes, ...(current.items ?? [])].map(({ id }) => id));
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
        svgInfoCache.delete(file);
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

  async savePlugin(
    canvasId: string,
    input: PluginInput,
    options: CanvasRevisionOptions & { bindStage?: { id?: string; title?: string } } = {}
  ): Promise<SvgCanvasPluginManifest> {
    const bundle = pluginBundle(pluginManifest(input), input.files);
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
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        ...(items.length ? { items } : {}),
      };
      this.writePluginBundle(directory, bundle);
      try {
        this.writeDocument(updated);
      } catch (error) {
        if (previous) this.writePluginBundle(directory, previous);
        else fs.rmSync(this.pluginDirectory(canonicalCanvasId, pluginId), { recursive: true });
        throw error;
      }
      return bundle.manifest;
    });
  }

  async readPluginFile(
    canvasId: string,
    pluginId: string,
    relPath?: string
  ): Promise<{ content: Buffer; contentType: string }> {
    return this.withCanvasRead(canvasId, (canonicalCanvasId) => {
      this.canvasFilePath(canonicalCanvasId);
      const folder = this.pluginDirectory(canonicalCanvasId, pluginId);
      const fileName = relPath ?? this.readPluginManifest(folder, pluginId).entry;
      const content = this.readPluginBytes(folder, fileName);
      return { content, contentType: PLUGIN_CONTENT_TYPES[path.extname(fileName).toLowerCase()] };
    });
  }

  async deletePlugin(canvasId: string, pluginId: string, expectedRevision?: number): Promise<void> {
    if (!validatePluginId(pluginId)) pluginError('插件 ID 无效。');
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, expectedRevision);
      const folder = this.canvasDirectory(canvasId, ['plugins', pluginId]);
      if (!folder) return;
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
          revision: current.revision + 1,
          updatedAt: new Date().toISOString(),
          ...(items ? { items } : {}),
        });
      } catch (error) {
        fs.renameSync(backup, folder);
        throw error;
      }
      fs.rmSync(backup, { recursive: true });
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
      this.canvasFilePath(canonicalTargetId);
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
      this.writePluginBundle(this.ensureDir(path.join(root, canonicalTargetId, 'plugins')), copied);
      return copied.manifest;
    });
  }

  async exportCanvasBundle(canvasId: string): Promise<SvgCanvasBundleV1> {
    return this.withDocumentSnapshot(canvasId, (document) => {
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
        if (item.type !== 'image' || bundle.images[item.imagePath]) continue;
        const relative = [this.canvasRootRelative, id, 'images', item.imagePath]
          .filter(Boolean)
          .join('/');
        if (fs.statSync(this.safeFile(relative)).size > MAX_CANVAS_IMAGE_BYTES) {
          throw new SvgStoreError('单张参考图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
        }
        const { content, mimeType } = this.readImageFile(id, item.imagePath);
        bundle.images[item.imagePath] = { mimeType, dataBase64: content.toString('base64') };
        assetBytes += bundle.images[item.imagePath].dataBase64.length;
        assertBundleBytes(assetBytes);
      }
      for (const id of pluginIds) {
        bundle.plugins[id] = this.readPluginBundle(document.id, id);
        assetBytes += Buffer.byteLength(JSON.stringify(bundle.plugins[id]));
        assertBundleBytes(assetBytes);
      }
      this.validateBundleReferences(document, bundle.images, bundle.plugins);
      checkBundleSize(bundle);
      return bundle;
    });
  }

  private validateBundleReferences(
    document: SvgCanvasDocument,
    images: Record<string, unknown>,
    plugins: Record<string, PluginBundle>
  ): void {
    for (const item of document.items ?? []) {
      if (item.type === 'image' && !hasOwn(images, item.imagePath)) {
        bundleError('画布包缺少参考图片。');
      }
      if (item.type === 'sandbox' && item.spec.pluginId && !hasOwn(plugins, item.spec.pluginId)) {
        bundleError('画布包缺少舞台使用的插件。');
      }
    }
  }

  async importCanvasBundle(rawBundle: unknown): Promise<SvgCanvasDocument> {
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
    if (
      !original ||
      original.schema !== SVG_CANVAS_SCHEMA ||
      !Array.isArray(original.nodes) ||
      !svgSources ||
      !imageSources ||
      !pluginSources ||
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
    const document = this.normalizeDocument(
      {
        ...original,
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
    this.validateBundleReferences(document, imageSources, plugins);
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
      const svgPattern = this.expectedSvgRelativePattern(canonicalCanvasId);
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
        if (
          !svgPattern.test(rawSvgPath) ||
          rawSvgPath.toLowerCase() !== expectedSvgPath.toLowerCase()
        ) {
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
        const info = applySvgSpec(this.inspectFile(fullSvg), declared, assembly?.parts.length);
        const { spec: effectiveSpec, capabilities } = info;
        if (prior && JSON.stringify(effectiveSpec ?? null) !== JSON.stringify(prior.spec ?? null)) {
          specChangedNodeIds.push(nodeId);
        }

        const rawGroupId = candidate.groupId !== undefined ? candidate.groupId : prior?.groupId;
        const groupId =
          typeof rawGroupId === 'string' && ITEM_ID_PATTERN.test(rawGroupId.trim())
            ? rawGroupId.trim()
            : undefined;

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
          ? normalizeCanvasItems(input.items, validGroupIds)
          : normalizeCanvasItems(current.items ?? [], validGroupIds);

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
        if (priorItem.locked !== true) continue;
        const nextItem = nextItemsById.get(priorItem.id);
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
      const edges = normalizeEdges(edgesInput, nextNodes, nextItems);
      const zOrderInput = input.zOrder === undefined ? current.zOrder : input.zOrder;
      const zOrder = normalizeZOrder(zOrderInput, nextNodes, nextItems);
      const updated: SvgCanvasDocument = {
        schema: SVG_CANVAS_SCHEMA,
        id: canonicalCanvasId,
        title:
          input.title !== undefined ? sanitizeSvgTitle(input.title, current.title) : current.title,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        camera: input.camera ? normalizeCamera(input.camera) : current.camera,
        nodes: nextNodes,
        ...(nextItems.length > 0 ? { items: nextItems } : {}),
        ...(nextGroups.length > 0 ? { groups: nextGroups } : {}),
        ...(edgesInput !== undefined ? { edges } : {}),
        ...(zOrder && zOrder.length > 0 ? { zOrder } : {}),
      };
      if (fileChanges.size > 0) {
        this.writeDocumentWithFiles(updated, fileChanges);
      } else {
        this.writeDocument(updated);
      }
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

  private async appendSvgArtboard(
    canvasId: string,
    options: ArtboardPlacement & {
      title: string;
      content: string;
      sourceAssetPath?: string;
      spec?: unknown;
    }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode; edge?: SvgCanvasEdge }> {
    const declared =
      options.spec !== undefined ? this.resolveExplicitSpec(options.spec) : undefined;
    const info = inspectSvgContent(options.content, declared);
    await options.preflight?.(options.content, info);
    return this.withCanvasLock(canvasId, () => {
      const current = this.readDocument(canvasId, false);
      checkRevision(current, options.expectedRevision);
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
        layers: info.layers,
        capabilities,
        qa: info.qa,
        ...(effectiveSpec ? { spec: effectiveSpec } : {}),
      };

      const nextNodes = [...current.nodes, node];
      let nextEdges = current.edges;
      let createdEdge: SvgCanvasEdge | undefined;
      if (options.linkFrom) {
        const fromId = options.linkFrom.fromId;
        const [normalizedEdge] = normalizeEdges(
          [
            {
              id: randomUUID(),
              fromId,
              toId: nodeId,
              ...(options.linkFrom.fromSide ? { fromSide: options.linkFrom.fromSide } : {}),
              ...(options.linkFrom.toSide ? { toSide: options.linkFrom.toSide } : {}),
              ...(options.linkFrom.label ? { label: options.linkFrom.label } : {}),
            },
          ],
          nextNodes,
          current.items ?? []
        );
        if (!normalizedEdge) {
          throw new SvgStoreError('连线起点不存在。', 404, 'EDGE_ENDPOINT_NOT_FOUND');
        }
        createdEdge = normalizedEdge;
        nextEdges = normalizeEdges(
          [...(current.edges ?? []), createdEdge],
          nextNodes,
          current.items ?? []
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
      this.writeDocumentWithFiles(
        updated,
        new Map([[path.join(svgsDir, nodeId + '.svg'), options.content]])
      );
      return { document: updated, node, ...(createdEdge ? { edge: createdEdge } : {}) };
    });
  }

  async createSvgArtboard(
    canvasId: string,
    options: ArtboardPlacement & {
      title?: string;
      content?: string;
      spec?: unknown;
    } = {}
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode; edge?: SvgCanvasEdge }> {
    const content =
      options.content !== undefined
        ? options.content
        : createBlankSvgContent(options.width ?? 256, options.height ?? 256);
    const title = sanitizeSvgTitle(options.title, '新建 SVG');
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
      content: string;
      spec?: unknown;
    }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
    const title = sanitizeSvgTitle(
      options.title || (options.filename ? stripExtension(options.filename) : undefined),
      '导入的 SVG'
    );
    return this.appendSvgArtboard(canvasId, {
      ...options,
      title,
      content: options.content,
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
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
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
      spec,
    });
  }

  async updateArtboardSvg(
    canvasId: string,
    nodeId: string,
    options: UpdateArtboardOptions
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    let nextOptions = options;
    if (options.preflight) {
      const { snapshot, svgText, info } = await this.withDocumentSnapshot(
        canonicalCanvasId,
        (snapshot) => {
          checkRevision(snapshot, options.expectedRevision);
          const prior = snapshot.nodes.find((item) => item.id === canonicalNodeId);
          if (!prior) {
            throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
          }
          assertEditable(prior, options);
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
            prior.assembly?.parts.length
          );
          return { snapshot, svgText, info };
        }
      );
      await options.preflight(svgText, info);
      nextOptions = {
        ...options,
        preflight: undefined,
        expectedRevision: options.expectedRevision ?? snapshot.revision,
      };
    }
    return this.withCanvasLock(canonicalCanvasId, () =>
      this.updateArtboard(canonicalCanvasId, canonicalNodeId, nextOptions)
    );
  }

  async patchArtboardLayer(
    canvasId: string,
    nodeId: string,
    options: CanvasRevisionOptions &
      SvgLayerPatch & { layerId: string; force?: boolean; locked?: false }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode; undoPath: string }> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    return this.withCanvasLock(canonicalCanvasId, async () => {
      const current = this.readDocument(canonicalCanvasId, false);
      checkRevision(current, options.expectedRevision);
      const node = current.nodes.find((entry) => entry.id === canonicalNodeId);
      if (!node) throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
      assertEditable(node, options);
      const previousContent = fs.readFileSync(this.safeFile(node.svgPath), 'utf8');
      const content = patchSvgLayer(previousContent, options.layerId, options);
      const folder = this.ensureDir(
        path.join(this.canvasRootAbsolute(true)!, canonicalCanvasId, 'undo')
      );
      const undoPath = path.join(folder, canonicalNodeId + '.svg');
      const result = await this.updateArtboard(
        canonicalCanvasId,
        canonicalNodeId,
        { force: options.force, locked: options.locked, content },
        {
          path: undoPath,
          content: previousContent,
        }
      );
      return { ...result, undoPath };
    });
  }

  private async updateArtboard(
    canvasId: string,
    nodeId: string,
    options: UpdateArtboardOptions,
    undo?: { path: string; content: string }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    const current = this.readDocument(canonicalCanvasId, false);
    checkRevision(current, options?.expectedRevision);
    const index = current.nodes.findIndex((item) => item.id === canonicalNodeId);
    if (index < 0) {
      throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
    }
    const prior = current.nodes[index];
    assertEditable(prior, options);
    if (prior.assembly && options.content !== undefined) {
      throw new SvgStoreError(
        '组合装配画板的 SVG 由源部件自动生成，请通过组合接口或编辑源部件修改。',
        409,
        'ASSEMBLY_EDIT_REQUIRED',
        { nodeId: prior.id }
      );
    }
    let nextNode: SvgArtboardNode = {
      ...prior,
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
    const svgText =
      options.content !== undefined ? options.content : fs.readFileSync(fullSvg, 'utf8');
    const declared =
      options.spec === null
        ? undefined
        : options.spec !== undefined &&
            (!options.companionSpec || prior.spec?.source !== 'explicit')
          ? this.resolveExplicitSpec(options.spec)
          : this.declaredSpec(prior.spec, prior.assembly);
    const info = applySvgSpec(inspectSvgStructure(svgText), declared, prior.assembly?.parts.length);
    await options.preflight?.(svgText, info);
    const { spec: effectiveSpec, capabilities } = info;

    const changes = new Map<string, string>();
    if (undo) changes.set(undo.path, undo.content);
    if (options.content !== undefined) changes.set(fullSvg, options.content);

    nextNode = {
      ...nextNode,
      viewBox: info.viewBox,
      byteSize: info.byteSize,
      contentHash: info.contentHash,
      layers: info.layers,
      capabilities,
      qa: info.qa,
    };
    if (effectiveSpec) {
      nextNode.spec = effectiveSpec;
    } else {
      delete nextNode.spec;
    }

    const nextNodes = current.nodes.slice();
    nextNodes[index] = nextNode;

    // Auto-sync any assembly artboards in this canvas (multi-hop DAG topological order)
    if (
      options.content !== undefined ||
      options.spec !== undefined ||
      options.title !== undefined
    ) {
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
    this.writeDocumentWithFiles(updated, changes);
    return { document: updated, node: nextNode };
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
      nodes[idx] = this.recomputeAssemblyNode(nodes, dep, changes);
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
        this.declaredSpec(source.spec, source.assembly)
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
    overrideSpec?: unknown
  ): SvgArtboardNode {
    if (!node.assembly) return node;
    const resolved = this.resolveAssemblyParts(nodes, node.assembly, changes);
    const composedSvg = composeAssemblySvg(node.assembly, resolved);

    const mergedSpec = mergeAssemblySpecs(resolved);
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
      node.assembly.parts.length
    );
    const { spec: effectiveSpec, capabilities } = info;
    changes.set(this.safeFile(node.svgPath), composedSvg);

    const next: SvgArtboardNode = {
      ...node,
      viewBox: info.viewBox,
      byteSize: info.byteSize,
      contentHash: info.contentHash,
      layers: info.layers,
      capabilities,
      qa: info.qa,
    };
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
        assembly.parts.length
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
      const nextNode = this.recomputeAssemblyNode(current.nodes, draftNode, changes, options.spec);

      const nextNodes = current.nodes.slice();
      nextNodes[index] = nextNode;
      this.propagateDependentAssemblies(nextNodes, [nodeId], changes, { force: options.force });
      const updated: SvgCanvasDocument = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        nodes: nextNodes,
      };
      this.writeDocumentWithFiles(updated, changes);
      return { document: updated, node: nextNode };
    });
  }

  async duplicateArtboard(
    canvasId: string,
    nodeId: string,
    options?: CanvasRevisionOptions & { x?: number; y?: number; title?: string; groupId?: string }
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode }> {
    return this.withCanvasLock(canvasId, () => {
      assertUuid(canvasId, '画布标识');
      const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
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
      const source = current.nodes.find((item) => item.id === canonicalNodeId);
      if (!source) {
        throw new SvgStoreError('要复制的 SVG 画板不存在。', 404, 'NOT_FOUND');
      }
      const fullSvg = this.safeFile(source.svgPath);
      const svgContent = fs.readFileSync(fullSvg, 'utf8');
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
      delete clonedNode.locked;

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

  async saveCanvasImage(
    canvasId: string,
    options: { dataBase64: string; mimeType: string; name?: string }
  ): Promise<{ imagePath: string; byteSize: number; mimeType: string }> {
    const canonicalCanvasId = normalizeUuid(canvasId, '画布标识');
    return this.withCanvasLock(canonicalCanvasId, () => {
      this.readDocument(canonicalCanvasId, false);

      const mime = (options.mimeType || '').trim().toLowerCase();
      const ext = IMAGE_MIME_TO_EXT[mime];
      if (!ext) {
        throw new SvgStoreError('仅支持 PNG、JPG、WebP 或 GIF 图片。', 400, 'UNSUPPORTED_IMAGE');
      }
      const cleaned = (options.dataBase64 || '').replace(/^data:[^;]+;base64,/i, '').trim();
      const buffer = Buffer.from(cleaned, 'base64');
      if (buffer.length === 0) {
        throw new SvgStoreError('图片内容为空。', 400, 'INVALID_IMAGE');
      }
      if (buffer.length > MAX_CANVAS_IMAGE_BYTES) {
        throw new SvgStoreError('单张参考图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
      }
      const imagePath = `img_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}.${ext}`;
      const canvasRoot = this.canvasRootAbsolute(true)!;
      const imagesDir = this.ensureDir(path.join(canvasRoot, canonicalCanvasId, 'images'));
      this.atomicWrite(imagesDir, imagePath, buffer);
      return { imagePath, byteSize: buffer.length, mimeType: EXT_TO_IMAGE_MIME[ext] || mime };
    });
  }

  async readCanvasImage(canvasId: string, fileName: string) {
    return this.withCanvasRead(canvasId, (id) => this.readImageFile(id, fileName));
  }

  private readImageFile(canonicalCanvasId: string, fileName: string) {
    if (!SAFE_IMAGE_NAME_PATTERN.test(fileName)) {
      throw new SvgStoreError('图片文件名无效。', 400, 'UNSAFE_PATH');
    }
    const rel = normalizePosixRelative(
      `${this.canvasRootRelative}/${canonicalCanvasId}/images/${fileName}`
    );
    const full = this.safeFile(rel);
    const content = fs.readFileSync(full);
    const ext = path.extname(fileName).slice(1).toLowerCase();
    const mimeType = EXT_TO_IMAGE_MIME[ext] || 'application/octet-stream';
    const etag = `"${createHash('sha1').update(content).digest('hex')}"`;
    return { content, mimeType, etag, filePath: full };
  }

  async copyCanvasImage(sourceCanvasId: string, targetCanvasId: string, imagePath: string) {
    const { image, dimensions } = await this.withCanvasRead(sourceCanvasId, (id) => {
      const source = this.readDocument(id, false);
      const image = this.readImageFile(id, imagePath);
      const item = source.items?.find(
        (entry): entry is SvgImageItem => entry.type === 'image' && entry.imagePath === imagePath
      );
      return { image, dimensions: imageDimensions(image.filePath, image.content) ?? item };
    });
    if (!dimensions) throw new SvgStoreError('无法读取参考图尺寸。', 400, 'INVALID_IMAGE');
    const { imagePath: copiedPath, byteSize } = await this.saveCanvasImage(targetCanvasId, {
      dataBase64: image.content.toString('base64'),
      mimeType: image.mimeType,
    });
    return {
      imagePath: copiedPath,
      naturalWidth: dimensions.naturalWidth,
      naturalHeight: dimensions.naturalHeight,
      byteSize,
    };
  }

  canvasImageInfo(canvasId: string, item: SvgImageItem) {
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
      const stat = storedStat(sourceFile);
      if (!stat?.isFile()) throw new SvgStoreError('参考图文件不存在。', 404, 'NOT_FOUND');
      if (stat.size > MAX_CANVAS_IMAGE_BYTES) {
        throw new SvgStoreError('单张参考图片不能超过 12 MiB。', 413, 'STORAGE_LIMIT');
      }
      const content = fs.readFileSync(sourceFile);
      const dimensions = imageDimensions(sourceFile, content);
      if (!dimensions) throw new SvgStoreError('无法读取参考图尺寸。', 400, 'INVALID_IMAGE');
      const id = randomUUID();
      const imagePath = id + '.' + ext;
      const scale = Math.min(1, 520 / Math.max(dimensions.naturalWidth, dimensions.naturalHeight));
      const width = Math.max(12, Math.round(dimensions.naturalWidth * scale));
      const height = Math.max(12, Math.round(dimensions.naturalHeight * scale));
      const position = this.nextNodePosition(current.nodes, width, height, options.x, options.y);
      const item: SvgImageItem = {
        id,
        type: 'image',
        imagePath,
        ...dimensions,
        ...position,
        width,
        height,
        name: sanitizeSvgTitle(options.name, path.basename(sourceFile)),
      };
      const updated = {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        items: [...(current.items ?? []), item],
      };
      const folder = this.ensureDir(
        path.join(this.canvasRootAbsolute(true)!, current.id, 'images')
      );
      this.atomicWrite(folder, imagePath, content);
      try {
        this.writeDocument(updated);
      } catch (error) {
        fs.rmSync(path.join(folder, imagePath), { force: true });
        throw error;
      }
      return { document: updated, image: this.canvasImageInfo(current.id, item) };
    });
  }

  async readArtboardSvg(
    canvasId: string,
    nodeId: string
  ): Promise<{ content: Buffer; file: string; etag: string }> {
    const { content, file, node } = await this.inspectNodeSnapshot(canvasId, nodeId);
    return { content, file, etag: `"${node.contentHash}"` };
  }

  async inspectNodeSnapshot(canvasId: string, nodeId: string) {
    const canonicalNodeId = normalizeUuid(nodeId, '画板标识');
    return this.withDocumentSnapshot(canvasId, (document) => {
      const node = document.nodes.find((item) => item.id === canonicalNodeId);
      if (!node) {
        throw new SvgStoreError('SVG 画板不存在。', 404, 'NOT_FOUND');
      }
      const { file, content } = this.readVerifiedSvg(node.svgPath, node.contentHash, node.byteSize);
      const structure = this.inspectVerifiedSvg(file, content, node.contentHash);
      return { document, node, content, file, structure };
    });
  }

  async readArtboardInline(canvasId: string, nodeId: string): Promise<ArtboardInlinePayload> {
    const { node, content, structure } = await this.inspectNodeSnapshot(canvasId, nodeId);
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
    return {
      id: node.id,
      contentHash: info.contentHash,
      etag: `"inline-${info.contentHash}-${specHash}"`,
      svg: sanitizeAndScopeSvg(content.toString('utf8'), node.id),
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

  async deliverArtboard(
    canvasId: string,
    nodeId: string,
    options: CanvasRevisionOptions & { targetPath?: string; overwrite?: boolean } = {}
  ): Promise<{ document: SvgCanvasDocument; node: SvgArtboardNode; assetPath: string }> {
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
      const sourceFile = this.safeFile(node.svgPath);
      const content = fs.readFileSync(sourceFile);
      inspectSvgStructure(content.toString('utf8'));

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
      return { document: updatedDoc, node: updatedNode, assetPath };
    });
  }
}
