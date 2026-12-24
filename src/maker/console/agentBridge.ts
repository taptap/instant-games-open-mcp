import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { sanitizeDiagnosticValue } from '../server/diagnosticRedaction.js';
import { getMakerHome } from '../storage.js';
import type { ConsoleProjects } from './projects.js';
import type { ConsoleTasks } from './tasks.js';
import { ConsoleError, type ConsoleTask } from './types.js';
import { isValidWorkbenchSessionId } from './workbenchState.js';

const REQUEST_KEY_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;
const HOST_KIND_PATTERN = /^[a-z0-9_-]{1,32}$/;
const INSTANCE_ID_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;

const MAX_SESSIONS_PER_CONNECTION = 64;
const MAX_INFLIGHT_DISPATCHES = 8;
const MAX_RECENT_REQUEST_KEYS = 256;
const DEFAULT_ACK_TIMEOUT_MS = 15_000;
const REQUEST_KEY_DEDUP_TTL_MS = 5 * 60 * 1000;

// Match Cindy targets.send limits (32768 UTF-16 context, 64000 combined) and keep JSON-encoded
// NDJSON frames well below MAX_IPC_LINE_BYTES even with dense Unicode or control escapes.
const MAX_BRIDGE_TEXT_CHARS = 1024;
const MAX_BRIDGE_CONTEXT_CHARS = 32_000;
const MAX_BRIDGE_COMBINED_CHARS = 60_000;
const MAX_OUTBOUND_FRAME_BYTES = 96 * 1024;
const MAX_IPC_LINE_BYTES = 256 * 1024;

export interface AgentBridgeSession {
  sessionId: string;
  label: string;
  hostKind: string;
  hostName: string;
}

export interface AgentBridgeProjectView {
  projectKey: string;
  session: AgentBridgeSession | null;
}

export type AgentBridgeDispatchAction = 'fix_build_failure' | 'project_check' | 'git_prompt';

export interface AgentBridgeDispatchInput {
  projectKey: unknown;
  sessionId: unknown;
  requestKey: unknown;
  action: unknown;
  taskId?: unknown;
  mode?: unknown;
  prompt?: unknown;
  title?: unknown;
}

export interface AgentBridgeDispatchResult {
  ok: boolean;
  status: 'accepted' | 'rejected' | 'uncertain';
  requestKey: string;
  sessionId?: string;
  label?: string;
  hostKind?: string;
  message: string;
  code?: string;
}

interface ProjectBinding {
  projectKey: string;
  sessionId: string;
  label: string;
  hostKind: string;
  hostName: string;
  connectionEpoch: number;
  registeredAt: number;
}

interface BridgeConnection {
  epoch: number;
  socket: net.Socket;
  // Project keys currently bound to this connection.
  projects: Set<string>;
}

interface InflightDispatch {
  requestKey: string;
  sessionId: string;
  projectKey: string;
  connectionEpoch: number;
  label: string;
  hostKind: string;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: AgentBridgeDispatchResult) => void;
}

interface RecentRequestRecord {
  connectionEpoch: number;
  sessionId: string;
  projectKey: string;
  status: 'inflight' | 'accepted' | 'rejected' | 'uncertain';
  recordedAt: number;
  result?: AgentBridgeDispatchResult;
}

export type AgentBridgeLogLevel = 'info' | 'warn' | 'error';

export interface ConsoleAgentBridgeOptions {
  instanceId?: string;
  registry: ConsoleProjects;
  tasks: ConsoleTasks;
  /** Called on real bridge traffic (register/dispatch/ack), never on idle ping. */
  onActivity?: () => void;
  /** Optional sanitized diagnostic log sink for console log viewer (scoped by optional projectKey). */
  onLog?: (level: AgentBridgeLogLevel, message: string, projectKey?: string) => void;
  ipcPath?: string;
  bridgeDir?: string;
  ackTimeoutMs?: number;
  now?: () => number;
  enabled?: boolean;
}

function sanitizeShortLabel(raw: unknown, fallback: string): string {
  const cleaned = typeof raw === 'string' ? raw.replace(/[\r\n\t]+/g, ' ').trim() : '';
  const safe = String(sanitizeDiagnosticValue(cleaned || fallback)).trim();
  return (safe || fallback).slice(0, 80);
}

function sanitizeHostKind(raw: unknown): string {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (HOST_KIND_PATTERN.test(normalized)) return normalized;
  }
  return 'cindy';
}

function defaultHostNameForKind(hostKind: string): string {
  const known: Record<string, string> = {
    cindy: 'Cindy',
    workbuddy: 'WorkBuddy',
    codex: 'Codex',
    claude: 'Claude',
  };
  return known[hostKind] || hostKind;
}

function sanitizeHostName(raw: unknown, hostKind: string): string {
  const fallback = defaultHostNameForKind(hostKind);
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  return sanitizeShortLabel(raw, fallback).slice(0, 32);
}

function trimMiddle(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const keep = Math.max(128, Math.floor((maxChars - 64) / 2));
  const head = text.slice(0, keep).trimEnd();
  const tail = text.slice(-keep).trimStart();
  return `${head}\n\n...（中间日志已省略，原长 ${text.length} 字符）...\n\n${tail}`.slice(
    0,
    maxChars
  );
}

function nestedTaskResult(task: ConsoleTask): Record<string, unknown> | undefined {
  const raw = task.result;
  if (!raw || typeof raw !== 'object') return undefined;
  const outer = raw as Record<string, unknown>;
  if (outer.result && typeof outer.result === 'object') {
    return outer.result as Record<string, unknown>;
  }
  return outer;
}

function formatValueText(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function isDispatchableLuaCheckFailure(task: ConsoleTask): boolean {
  if (task.action !== 'lua-lsp.check') return false;
  const result = nestedTaskResult(task);
  if (result?.ready === false) return false;
  return (
    task.status === 'failed' || (typeof result?.errorCount === 'number' && result.errorCount > 0)
  );
}

function buildFailureSummary(task: ConsoleTask): string {
  const error = typeof task.error === 'string' ? task.error.trim() : '';
  const result = nestedTaskResult(task);
  if (task.action === 'lua-lsp.check') {
    const summary = typeof result?.summary === 'string' ? result.summary.trim() : '';
    if (summary) return summary;
    const firstLine = error.split('\n').find((line) => line.trim());
    return firstLine || 'Lua 检查未通过。';
  }
  if (/BLACKLISTED|Account restricted|账号受到限制/i.test(error)) {
    return 'Maker 账号受到限制，请联系管理员核实账号状态。';
  }
  const submit = result?.submitResult as Record<string, unknown> | undefined;
  const failure = submit?.failure as Record<string, unknown> | undefined;
  if (failure?.classification === 'auth' || /returned error: (401|403)/i.test(error)) {
    return '项目同步被拒绝，远端构建未启动。';
  }
  if (result?.mode === 'submit_failed_before_build') return '代码提交失败，远端构建未启动。';
  if (result?.mode === 'remote_build_failed' || result?.mode === 'build_failed_after_submit') {
    return '远端构建失败。';
  }
  if (
    result?.mode === 'settings_invalid_before_build' ||
    result?.mode === 'project_invalid_before_build'
  ) {
    return '项目检查未通过，构建未启动。';
  }
  const firstLine = error.split('\n').find((line) => line.trim());
  return firstLine || '构建失败。';
}

function buildFailureDetails(task: ConsoleTask): string {
  const result = nestedTaskResult(task);
  const lines: string[] = [];
  const error = typeof task.error === 'string' ? task.error.trim() : '';
  if (task.action === 'lua-lsp.check') {
    const issues = Array.isArray(result?.issues)
      ? result.issues.map((item) => formatValueText(item).trim()).filter(Boolean)
      : [];
    if (issues.length > 0) lines.push(issues.join('\n'));
    if (error && !lines.some((line) => line.includes(error))) lines.push(error);
    const output = typeof task.output === 'string' ? task.output.trim() : '';
    if (output && !lines.some((line) => line.includes(output))) lines.push(output);
    return lines.join('\n\n').trim();
  }
  if (error) lines.push(error);

  const submit = result?.submitResult as Record<string, unknown> | undefined;
  const gitFailure = submit?.failure as Record<string, unknown> | undefined;
  const buildFailure = result?.buildFailure as Record<string, unknown> | undefined;
  const extras: Array<[string, unknown]> = [];
  if (result?.mode) extras.push(['失败阶段', result.mode]);
  extras.push(
    ['Git 状态', submit?.status],
    ['Git 分类', gitFailure?.classification],
    ['Git 命令', gitFailure?.command],
    ['Git 退出码', gitFailure?.exitCode],
    ['下一步', gitFailure?.nextAction ?? buildFailure?.nextAction],
    ['Git 错误', gitFailure?.message],
    ['Git stderr', gitFailure?.stderr],
    ['Git stdout', gitFailure?.stdout],
    ['服务端错误', buildFailure?.message ?? result?.resultText],
    ['构建错误名', buildFailure?.name]
  );
  for (const [label, value] of extras) {
    const rendered = formatValueText(value);
    if (rendered && !error.includes(rendered)) {
      lines.push(`${label}：${rendered}`);
    }
  }
  return lines.join('\n').trim();
}

const MAX_GIT_PROMPT_CHARS = 8_000;

function fitContextPayload(
  text: string,
  header: string,
  rawDetails: string
): { text: string; context: string } {
  let detailBudget = Math.max(
    512,
    Math.min(
      MAX_BRIDGE_CONTEXT_CHARS - header.length - 8,
      MAX_BRIDGE_COMBINED_CHARS - text.length - header.length - 8
    )
  );
  const maxPayloadJsonBytes = MAX_OUTBOUND_FRAME_BYTES - 4096;
  let context = `${header}\n${trimMiddle(rawDetails, detailBudget)}`.slice(
    0,
    MAX_BRIDGE_CONTEXT_CHARS
  );
  while (
    detailBudget > 256 &&
    Buffer.byteLength(JSON.stringify({ text, context }), 'utf8') > maxPayloadJsonBytes
  ) {
    detailBudget = Math.max(256, Math.floor(detailBudget * 0.7));
    context = `${header}\n${trimMiddle(rawDetails, detailBudget)}`.slice(
      0,
      MAX_BRIDGE_CONTEXT_CHARS
    );
  }
  return { text, context };
}

export function buildFixBuildFailurePayload(
  task: ConsoleTask,
  projectName: string
): { text: string; context: string } {
  const isLuaCheck = task.action === 'lua-lsp.check';
  const safeProject = sanitizeShortLabel(projectName, '当前项目');
  const rawSummary = String(sanitizeDiagnosticValue(buildFailureSummary(task))).trim();
  const shortSummary =
    rawSummary.replace(/\s+/g, ' ').slice(0, 180) || (isLuaCheck ? 'Lua 检查未通过' : '构建失败');
  const text = (
    isLuaCheck
      ? `我在 TapTap 制造工作台执行 Lua 检查未通过（${safeProject}：${shortSummary}），请帮我定位原因并修复。`
      : `我在 TapTap 制造工作台执行构建失败（${safeProject}：${shortSummary}），请帮我定位原因并修复。`
  ).slice(0, MAX_BRIDGE_TEXT_CHARS);

  const rawDetails = String(
    sanitizeDiagnosticValue(
      buildFailureDetails(task) ||
        task.error ||
        (isLuaCheck ? 'Lua 检查未通过，未返回详细诊断。' : '未知构建错误')
    )
  ).trim();
  const header = [
    isLuaCheck ? '来源：TapTap 制造工作台（Lua 检查报错）' : '来源：TapTap 制造工作台（构建失败）',
    `项目：${safeProject}`,
    `任务 ID：${task.id}`,
    `摘要：${shortSummary}`,
    '',
    isLuaCheck ? 'Lua 诊断日志：' : '报错日志：',
  ].join('\n');
  return fitContextPayload(text, header, rawDetails);
}

export function buildProjectCheckPayload(
  projectName: string,
  projectPath: string,
  mode: 'initial' | 'update' = 'update'
): { text: string; context: string } {
  const safeProject = sanitizeShortLabel(projectName, '当前项目');
  const safePath = String(sanitizeDiagnosticValue(projectPath))
    .replace(/[\r\n]+/g, ' ')
    .trim();
  const verb = mode === 'initial' ? '生成' : '更新';
  const text =
    `请使用 Maker 内置 maker-project-check Skill 为项目「${safeProject}」${verb}项目检查与素材整理建议。`.slice(
      0,
      MAX_BRIDGE_TEXT_CHARS
    );
  const details = [
    `项目绝对路径：${safePath}`,
    '执行要求：',
    '1. 先用 project-check collect 收集依据，再阅读真实源码，整理模块职责、模块关系和有源码依据的业务流程。',
    '2. 检查未被引用的资源候选、完全重复资源、超过 2K/4K 的图片，以及目录分类是否符合素材用途。',
    '3. 区分运行资源、创作原稿、历史文件和活动画布，说明动态引用与未核实项。',
    '4. 按 capabilities 的 organization 契约补充用途分组、逐项用途与保留/核实/迁移建议；看图和实际使用位置后分类，不确定的保留待分类。',
    '5. 核对生成注册表与画布来源/使用关系，画布缓存不随原图搬迁。',
    '6. 使用 project-check publish 保存结果到该项目的制造工作台「其他 → 项目检查」。不要自动删除、移动或压缩素材。',
  ].join('\n');
  const header = [
    '来源：TapTap 制造工作台（项目检查与素材整理）',
    `项目：${safeProject}`,
    '',
    '检查指令：',
  ].join('\n');
  return fitContextPayload(text, header, details);
}

export function buildGitPromptPayload(
  projectName: string,
  projectPath: string,
  rawPrompt: string,
  rawTitle?: unknown
): { text: string; context: string } {
  const safeProject = sanitizeShortLabel(projectName, '当前项目');
  const safeTitle = sanitizeShortLabel(rawTitle, 'Git 工作区处理');
  const safePath = String(sanitizeDiagnosticValue(projectPath))
    .replace(/[\r\n]+/g, ' ')
    .trim();
  const cleanedPrompt = String(sanitizeDiagnosticValue(rawPrompt)).trim();
  const text =
    `我在 TapTap 制造工作台需要处理项目「${safeProject}」的 ${safeTitle}，请按下方指令协助处理。`.slice(
      0,
      MAX_BRIDGE_TEXT_CHARS
    );
  const header = [
    `来源：TapTap 制造工作台（${safeTitle}）`,
    `项目：${safeProject}`,
    `项目路径：${safePath}`,
    '',
    '处理指令：',
  ].join('\n');
  return fitContextPayload(text, header, cleanedPrompt);
}

function defaultBridgeDir(): string {
  return path.join(getMakerHome(), 'console', 'bridge');
}

export function defaultBridgeIpcPath(instanceId: string, bridgeDir?: string): string {
  const safeId = INSTANCE_ID_PATTERN.test(instanceId)
    ? instanceId
    : createHash('sha256').update(instanceId).digest('hex').slice(0, 24);
  const shortHash = createHash('sha256').update(safeId).digest('hex').slice(0, 16);
  if (process.platform === 'win32') {
    // Note: Node's standard net.Server named pipe provides local-machine IPC without custom Win32 SDDL ACLs.
    // It does not claim isolation against other processes running under the same OS user.
    let username = 'user';
    try {
      username = os.userInfo().username || username;
    } catch {
      // Fall back when OS user info is unavailable.
    }
    const suffix = createHash('sha256').update(`${username}:${safeId}`).digest('hex').slice(0, 24);
    return `\\\\.\\pipe\\taptap-maker-bridge-${suffix}`;
  }
  const resolvedDir = bridgeDir ?? defaultBridgeDir();
  const preferred = path.join(resolvedDir, `b-${shortHash}.sock`);
  // Unix sun_path limit is 104 bytes on macOS and 108 on Linux; when using the default home dir,
  // fall back to a short user-private tmp dir if needed. Never silently bypass an explicit bridgeDir.
  if (bridgeDir !== undefined || Buffer.byteLength(preferred, 'utf8') <= 96) {
    return preferred;
  }
  const uid = typeof process.getuid === 'function' ? String(process.getuid()) : 'user';
  return path.join(os.tmpdir(), `tm-b-${uid}`, `b-${shortHash}.sock`);
}

function ensurePrivateUnixBridgeDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error('Bridge directory must be a real directory.');
  }
  if (typeof process.getuid === 'function' && stat.uid !== process.getuid()) {
    throw new Error('Bridge directory is not owned by the current user.');
  }
  if ((stat.mode & 0o077) !== 0) {
    fs.chmodSync(dir, 0o700);
    const rechecked = fs.lstatSync(dir);
    if ((rechecked.mode & 0o077) !== 0) {
      throw new Error('Bridge directory permissions are too open.');
    }
  }
}

async function cleanupStaleUnixSocket(socketPath: string): Promise<void> {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(socketPath);
  } catch {
    return;
  }
  if (!stat.isSocket()) {
    throw new Error('Bridge IPC path already exists and is not a socket.');
  }
  const active = await new Promise<boolean>((resolve) => {
    const probe = net.createConnection({ path: socketPath });
    const timer = setTimeout(() => {
      probe.destroy();
      resolve(true);
    }, 300);
    timer.unref?.();
    probe.once('connect', () => {
      clearTimeout(timer);
      probe.end();
      resolve(true);
    });
    probe.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve(error.code !== 'ECONNREFUSED' && error.code !== 'ENOENT');
    });
  });
  if (active) {
    throw new Error('Bridge IPC socket is already in use.');
  }
  fs.unlinkSync(socketPath);
}

/**
 * Simple, in-memory loopback IPC bridge between the local console server
 * and a local AI host (Phase 1: Cindy plugin Worker).
 *
 * Core rule: 1 project = at most 1 active AI session.
 * When a new session registers for the same project, it takes over the project slot
 * and notifies the previous session (`superseded`) so two AI sessions do not silently
 * operate on the same project in parallel.
 */
export class ConsoleAgentBridge {
  private readonly instanceId: string;
  private readonly registry: ConsoleProjects;
  private readonly tasks: ConsoleTasks;
  private readonly onActivity?: () => void;
  private readonly onLog?: (
    level: AgentBridgeLogLevel,
    message: string,
    projectKey?: string
  ) => void;
  private readonly ackTimeoutMs: number;
  private readonly now: () => number;
  private readonly enabled: boolean;
  private readonly targetIpcPath: string;
  private readonly isUnixSocket: boolean;

  private server: net.Server | undefined;
  private listeningPath: string | undefined;
  private closed = false;
  private connectionCounter = 0;

  private readonly connections = new Map<number, BridgeConnection>();
  // 1 projectKey -> 1 active session binding.
  private readonly bindings = new Map<string, ProjectBinding>();
  // Keyed by `${connectionEpoch}:${requestKey}` so concurrent connections never collide.
  private readonly inflight = new Map<string, InflightDispatch>();
  private readonly recentRequests = new Map<string, RecentRequestRecord>();

  constructor(options: ConsoleAgentBridgeOptions) {
    this.instanceId = options.instanceId || randomUUID();
    this.registry = options.registry;
    this.tasks = options.tasks;
    this.onActivity = options.onActivity;
    this.onLog = options.onLog;
    this.ackTimeoutMs = Math.max(200, options.ackTimeoutMs ?? DEFAULT_ACK_TIMEOUT_MS);
    this.now = options.now ?? (() => Date.now());
    this.enabled = options.enabled !== false;
    this.targetIpcPath =
      options.ipcPath ?? defaultBridgeIpcPath(this.instanceId, options.bridgeDir);
    this.isUnixSocket = process.platform !== 'win32' && !this.targetIpcPath.startsWith('\\\\.\\');
  }

  private log(level: AgentBridgeLogLevel, message: string, projectKey?: string): void {
    try {
      this.onLog?.(level, message, projectKey);
    } catch {
      // Never let log sink failures affect bridge behavior.
    }
  }

  get ipcPath(): string | undefined {
    return this.listeningPath;
  }

  get available(): boolean {
    return Boolean(this.listeningPath && !this.closed);
  }

  async start(): Promise<string | undefined> {
    if (!this.enabled || this.closed) return undefined;
    if (this.listeningPath) return this.listeningPath;
    try {
      if (this.isUnixSocket) {
        ensurePrivateUnixBridgeDir(path.dirname(this.targetIpcPath));
        await cleanupStaleUnixSocket(this.targetIpcPath);
      }
      const server = net.createServer((socket) => {
        this.attachConnection(socket);
      });
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.targetIpcPath, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });
      if (this.isUnixSocket) {
        try {
          fs.chmodSync(this.targetIpcPath, 0o600);
        } catch {
          // Best-effort tightening on platforms where socket mode is mutable.
        }
      }
      server.unref();
      server.on('error', (error) => {
        this.log(
          'warn',
          `IPC 服务异常（基础工作台不受影响）：${String(sanitizeDiagnosticValue(error instanceof Error ? error.message : String(error))).slice(0, 160)}`
        );
      });
      this.server = server;
      this.listeningPath = this.targetIpcPath;
      this.log('info', `IPC 管道已就绪：${this.listeningPath}`);
      return this.listeningPath;
    } catch (error) {
      // Never block normal console startup when bridge IPC cannot bind.
      this.listeningPath = undefined;
      this.log(
        'warn',
        `IPC 管道启动失败，已降级为仅本地工作台：${String(sanitizeDiagnosticValue(error instanceof Error ? error.message : String(error))).slice(0, 160)}`
      );
      return undefined;
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    for (const [key, item] of this.inflight.entries()) {
      clearTimeout(item.timer);
      this.inflight.delete(key);
      const result: AgentBridgeDispatchResult = {
        ok: false,
        status: 'uncertain',
        requestKey: item.requestKey,
        sessionId: item.sessionId,
        label: item.label,
        hostKind: item.hostKind,
        message: '控制台正在关闭，投递结果未知，请先查看对应对话。',
        code: 'CONSOLE_CLOSING',
      };
      this.recordOutcome(item, 'uncertain', result);
      item.resolve(result);
    }

    for (const conn of this.connections.values()) {
      try {
        conn.socket.destroy();
      } catch {
        // Ignore cleanup errors.
      }
    }
    this.connections.clear();
    this.bindings.clear();

    const server = this.server;
    this.server = undefined;
    const unlinkTarget = this.isUnixSocket ? this.listeningPath : undefined;
    this.listeningPath = undefined;

    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
    if (unlinkTarget) {
      try {
        fs.unlinkSync(unlinkTarget);
      } catch {
        // Ignore already removed socket file.
      }
    }
  }

  getSessionForProject(projectKey: string): AgentBridgeProjectView {
    const binding = this.bindings.get(projectKey);
    return {
      projectKey,
      session: binding
        ? {
            sessionId: binding.sessionId,
            label: binding.label,
            hostKind: binding.hostKind,
            hostName: binding.hostName,
          }
        : null,
    };
  }

  async dispatch(input: AgentBridgeDispatchInput): Promise<AgentBridgeDispatchResult> {
    if (typeof input.projectKey !== 'string' || !input.projectKey.trim()) {
      throw new ConsoleError('projectKey 参数无效。', 400);
    }
    if (!isValidWorkbenchSessionId(input.sessionId)) {
      throw new ConsoleError('sessionId 参数无效。', 400);
    }
    if (typeof input.requestKey !== 'string' || !REQUEST_KEY_PATTERN.test(input.requestKey)) {
      throw new ConsoleError('requestKey 参数无效。', 400);
    }
    const action = input.action;
    if (action !== 'fix_build_failure' && action !== 'project_check' && action !== 'git_prompt') {
      throw new ConsoleError('不支持的桥接动作。', 400);
    }
    let taskId: string | undefined;
    if (action === 'fix_build_failure') {
      if (typeof input.taskId !== 'string' || !input.taskId.trim() || input.taskId.length > 128) {
        throw new ConsoleError('taskId 参数无效。', 400);
      }
      taskId = input.taskId.trim();
    }
    let rawGitPrompt = '';
    if (action === 'git_prompt') {
      if (
        typeof input.prompt !== 'string' ||
        !input.prompt.trim() ||
        input.prompt.length > MAX_GIT_PROMPT_CHARS
      ) {
        throw new ConsoleError('prompt 参数无效或超过长度限制。', 400);
      }
      rawGitPrompt = input.prompt.trim();
    }
    const checkMode: 'initial' | 'update' = input.mode === 'initial' ? 'initial' : 'update';

    const projectKey = input.projectKey.trim();
    const sessionId = input.sessionId;
    const requestKey = input.requestKey;

    this.pruneRecentRequests();

    const project = this.registry.resolve(projectKey);
    const binding = this.bindings.get(project.key);
    if (!binding) {
      return {
        ok: false,
        status: 'rejected',
        requestKey,
        sessionId,
        code: 'SESSION_OFFLINE',
        message: '当前项目未连接在线的 Cindy 对话，请从 Cindy 打开或使用复制按钮。',
      };
    }
    if (binding.sessionId !== sessionId) {
      return {
        ok: false,
        status: 'rejected',
        requestKey,
        sessionId,
        code: 'SESSION_SUPERSEDED',
        message: `该项目当前已切换绑定到「${binding.label}」，请刷新状态后再发送。`,
      };
    }

    const conn = this.connections.get(binding.connectionEpoch);
    if (!conn || conn.socket.destroyed) {
      return {
        ok: false,
        status: 'rejected',
        requestKey,
        sessionId,
        code: 'HOST_DISCONNECTED',
        message: '宿主桥接连接已断开，消息未发出。',
      };
    }

    const inflightKey = `${binding.connectionEpoch}:${requestKey}`;
    const existing = this.recentRequests.get(inflightKey);
    if (existing) {
      if (existing.sessionId !== sessionId || existing.projectKey !== project.key) {
        throw new ConsoleError('requestKey 与历史请求冲突。', 409);
      }
      if (existing.status === 'inflight') {
        return {
          ok: false,
          status: 'uncertain',
          requestKey,
          sessionId,
          label: binding.label,
          hostKind: binding.hostKind,
          code: 'DUPLICATE_INFLIGHT',
          message: '相同请求正在发送中，请勿重复点击。',
        };
      }
      if (existing.result) return existing.result;
    }

    if (this.inflight.size >= MAX_INFLIGHT_DISPATCHES) {
      return {
        ok: false,
        status: 'rejected',
        requestKey,
        sessionId,
        label: binding.label,
        hostKind: binding.hostKind,
        code: 'TOO_MANY_INFLIGHT',
        message: '当前正在发送的请求过多，请稍后再试。',
      };
    }

    let payload: { text: string; context: string };
    let frameTaskId: string | undefined;
    if (action === 'fix_build_failure') {
      const task = this.tasks.get(taskId!);
      if (task.projectKey !== project.key) {
        throw new ConsoleError('任务不属于当前项目。', 400);
      }
      const allowedBuild = task.action === 'build' && task.status === 'failed';
      const allowedLua = isDispatchableLuaCheckFailure(task);
      if (!allowedBuild && !allowedLua) {
        throw new ConsoleError('仅支持发送失败的构建或 Lua 检查任务。', 400);
      }
      payload = buildFixBuildFailurePayload(task, project.name || project.path);
      frameTaskId = task.id;
    } else if (action === 'project_check') {
      payload = buildProjectCheckPayload(project.name || project.path, project.path, checkMode);
    } else {
      payload = buildGitPromptPayload(
        project.name || project.path,
        project.path,
        rawGitPrompt,
        input.title
      );
    }

    const { text, context: rawContext } = payload;
    const encodeFrame = (ctx: string): string =>
      `${JSON.stringify({
        type: 'dispatch',
        requestKey,
        sessionId,
        projectKey: project.key,
        delivery: 'queue',
        action,
        ...(frameTaskId ? { taskId: frameTaskId } : {}),
        text,
        context: ctx,
      })}\n`;

    let context = rawContext;
    let frame = encodeFrame(context);
    while (Buffer.byteLength(frame, 'utf8') > MAX_OUTBOUND_FRAME_BYTES && context.length > 512) {
      context = trimMiddle(context, Math.floor(context.length * 0.7));
      frame = encodeFrame(context);
    }
    if (Buffer.byteLength(frame, 'utf8') > MAX_OUTBOUND_FRAME_BYTES) {
      context = context.slice(0, 512);
      frame = encodeFrame(context);
    }

    this.onActivity?.();
    this.recentRequests.set(inflightKey, {
      connectionEpoch: binding.connectionEpoch,
      sessionId,
      projectKey: project.key,
      status: 'inflight',
      recordedAt: this.now(),
    });

    return new Promise<AgentBridgeDispatchResult>((resolve) => {
      const timer = setTimeout(() => {
        const pending = this.inflight.get(inflightKey);
        if (!pending) return;
        this.inflight.delete(inflightKey);
        const result: AgentBridgeDispatchResult = {
          ok: false,
          status: 'uncertain',
          requestKey,
          sessionId,
          label: binding.label,
          hostKind: binding.hostKind,
          code: 'ACK_TIMEOUT',
          message: '等待宿主确认超时，结果未知，请先查看对应 Cindy 对话，请勿重复发送。',
        };
        this.recordOutcome(pending, 'uncertain', result);
        resolve(result);
      }, this.ackTimeoutMs);
      timer.unref?.();

      const item: InflightDispatch = {
        requestKey,
        sessionId,
        projectKey: project.key,
        connectionEpoch: binding.connectionEpoch,
        label: binding.label,
        hostKind: binding.hostKind,
        timer,
        resolve,
      };
      this.inflight.set(inflightKey, item);

      try {
        conn.socket.write(frame, (err) => {
          if (!err) return;
          const pending = this.inflight.get(inflightKey);
          if (!pending) return;
          clearTimeout(pending.timer);
          this.inflight.delete(inflightKey);
          const result: AgentBridgeDispatchResult = {
            ok: false,
            status: 'uncertain',
            requestKey,
            sessionId,
            label: binding.label,
            hostKind: binding.hostKind,
            code: 'IPC_WRITE_ERROR',
            message: '桥接写入异常，投递结果未知，请先查看对应 Cindy 对话。',
          };
          this.recordOutcome(pending, 'uncertain', result);
          resolve(result);
        });
      } catch {
        clearTimeout(timer);
        this.inflight.delete(inflightKey);
        const result: AgentBridgeDispatchResult = {
          ok: false,
          status: 'rejected',
          requestKey,
          sessionId,
          label: binding.label,
          hostKind: binding.hostKind,
          code: 'IPC_UNAVAILABLE',
          message: '宿主桥接连接不可用，消息未发出。',
        };
        this.recordOutcome(item, 'rejected', result);
        resolve(result);
      }
    });
  }

  private attachConnection(socket: net.Socket): void {
    const epoch = ++this.connectionCounter;
    const conn: BridgeConnection = { epoch, socket, projects: new Set() };
    this.connections.set(epoch, conn);
    this.log('info', `宿主 IPC 连接 #${epoch} 已建立`);

    this.writeJson(socket, {
      type: 'hello',
      instanceId: this.instanceId,
      connectionEpoch: epoch,
      protocol: 1,
    });

    const pendingChunks: Buffer[] = [];
    let pendingBytes = 0;
    let terminated = false;

    const failOversizedFrame = () => {
      terminated = true;
      this.log('error', `宿主 IPC 连接 #${epoch} 收到超限帧，已断开`);
      pendingChunks.length = 0;
      pendingBytes = 0;
      socket.pause();
      try {
        socket.end(`${JSON.stringify({ type: 'error', code: 'FRAME_TOO_LARGE' })}\n`);
      } catch {
        socket.destroy();
      }
      const forceClose = setTimeout(() => {
        if (!socket.destroyed) socket.destroy();
      }, 200);
      forceClose.unref?.();
    };

    const processLineBuffer = (lineBuffer: Buffer) => {
      let end = lineBuffer.length;
      if (end > 0 && lineBuffer[end - 1] === 0x0d) end -= 1;
      if (end === 0) return;
      const line = lineBuffer.subarray(0, end).toString('utf8');
      if (!line.trim()) return;
      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        this.writeJson(socket, { type: 'error', code: 'INVALID_JSON' });
        return;
      }
      this.handleHostMessage(conn, msg);
    };

    socket.on('data', (raw: Buffer | string) => {
      if (terminated) return;
      const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw, 'utf8');
      let offset = 0;
      while (offset < chunk.length && !terminated) {
        const nlIndex = chunk.indexOf(0x0a, offset);
        if (nlIndex === -1) {
          const remaining = chunk.length - offset;
          if (pendingBytes + remaining > MAX_IPC_LINE_BYTES) {
            failOversizedFrame();
            return;
          }
          pendingChunks.push(offset === 0 ? chunk : chunk.subarray(offset));
          pendingBytes += remaining;
          return;
        }
        const segLen = nlIndex - offset;
        if (pendingBytes + segLen > MAX_IPC_LINE_BYTES) {
          failOversizedFrame();
          return;
        }
        const segment = chunk.subarray(offset, nlIndex);
        const lineBuffer =
          pendingChunks.length > 0 ? Buffer.concat([...pendingChunks, segment]) : segment;
        pendingChunks.length = 0;
        pendingBytes = 0;
        offset = nlIndex + 1;
        processLineBuffer(lineBuffer);
      }
    });

    const cleanup = () => {
      terminated = true;
      pendingChunks.length = 0;
      pendingBytes = 0;
      if (!this.connections.delete(epoch)) return;
      let released = 0;
      for (const projectKey of conn.projects) {
        const existing = this.bindings.get(projectKey);
        if (existing && existing.connectionEpoch === epoch) {
          this.bindings.delete(projectKey);
          released += 1;
        }
      }
      conn.projects.clear();
      this.log('info', `宿主 IPC 连接 #${epoch} 已断开（释放 ${released} 个项目绑定）`);
      for (const [key, item] of this.inflight.entries()) {
        if (item.connectionEpoch !== epoch) continue;
        clearTimeout(item.timer);
        this.inflight.delete(key);
        const result: AgentBridgeDispatchResult = {
          ok: false,
          status: 'uncertain',
          requestKey: item.requestKey,
          sessionId: item.sessionId,
          label: item.label,
          hostKind: item.hostKind,
          code: 'HOST_DISCONNECTED',
          message: '宿主连接在确认前断开，结果未知，请先查看对应 Cindy 对话。',
        };
        this.recordOutcome(item, 'uncertain', result);
        item.resolve(result);
      }
    };

    socket.once('close', cleanup);
    socket.once('error', cleanup);
  }

  private handleHostMessage(conn: BridgeConnection, msg: Record<string, unknown>): void {
    if (msg.type === 'ping') {
      // Idle ping never refreshes console 2h inactivity timer.
      this.writeJson(conn.socket, { type: 'pong' });
      return;
    }

    if (msg.type === 'register') {
      const sessionId = msg.sessionId;
      if (!isValidWorkbenchSessionId(sessionId)) {
        this.writeJson(conn.socket, {
          type: 'registered',
          ok: false,
          code: 'INVALID_SESSION_ID',
          message: 'sessionId 格式无效。',
        });
        return;
      }
      const projectKey = this.resolveRegisteredProjectKey(msg.projectKey, msg.projectPath);
      if (!projectKey) {
        this.writeJson(conn.socket, {
          type: 'registered',
          ok: false,
          sessionId,
          code: 'PROJECT_NOT_REGISTERED',
          message: '项目未在本地控制台登记或目录无效。',
        });
        return;
      }
      if (!conn.projects.has(projectKey) && conn.projects.size >= MAX_SESSIONS_PER_CONNECTION) {
        this.writeJson(conn.socket, {
          type: 'registered',
          ok: false,
          sessionId,
          code: 'SESSION_LIMIT',
          message: '单连接已达项目绑定上限。',
        });
        return;
      }

      // 1 project = 1 active session: if another session was bound to this project, take over and notify it.
      const prev = this.bindings.get(projectKey);
      let replacedSessionId: string | undefined;
      if (prev && prev.sessionId !== sessionId) {
        replacedSessionId = prev.sessionId;
        const prevConn = this.connections.get(prev.connectionEpoch);
        if (prevConn) {
          if (prev.connectionEpoch !== conn.epoch) {
            prevConn.projects.delete(projectKey);
          }
          this.writeJson(prevConn.socket, {
            type: 'superseded',
            projectKey,
            sessionId: prev.sessionId,
            replacedBySessionId: sessionId,
            message: '该项目已由新的对话接管。',
          });
        }
      } else if (prev && prev.connectionEpoch !== conn.epoch) {
        this.connections.get(prev.connectionEpoch)?.projects.delete(projectKey);
      }

      const hostKind = sanitizeHostKind(msg.hostKind);
      const binding: ProjectBinding = {
        projectKey,
        sessionId,
        label: sanitizeShortLabel(msg.label, `对话 ${sessionId.slice(0, 8)}`),
        hostKind,
        hostName: sanitizeHostName(msg.hostName, hostKind),
        connectionEpoch: conn.epoch,
        registeredAt: this.now(),
      };
      this.bindings.set(projectKey, binding);
      conn.projects.add(projectKey);
      this.onActivity?.();
      this.log(
        'info',
        `已绑定当前项目 → ${binding.hostName}（${binding.label}）${replacedSessionId ? '，已接管旧会话' : ''}`,
        projectKey
      );
      this.writeJson(conn.socket, {
        type: 'registered',
        ok: true,
        sessionId,
        projectKey,
        label: binding.label,
        hostKind: binding.hostKind,
        hostName: binding.hostName,
        ...(replacedSessionId ? { replacedSessionId } : {}),
      });
      return;
    }

    if (msg.type === 'unregister') {
      const sessionId = typeof msg.sessionId === 'string' ? msg.sessionId : undefined;
      const projectKey = typeof msg.projectKey === 'string' ? msg.projectKey.trim() : undefined;
      for (const key of Array.from(conn.projects)) {
        const existing = this.bindings.get(key);
        if (!existing || existing.connectionEpoch !== conn.epoch) continue;
        if (projectKey && key !== projectKey) continue;
        if (sessionId && existing.sessionId !== sessionId) continue;
        this.bindings.delete(key);
        conn.projects.delete(key);
      }
      this.writeJson(conn.socket, {
        type: 'unregistered',
        ok: true,
        ...(sessionId ? { sessionId } : {}),
        ...(projectKey ? { projectKey } : {}),
      });
      return;
    }

    if (msg.type === 'ack') {
      const requestKey = typeof msg.requestKey === 'string' ? msg.requestKey : '';
      const inflightKey = `${conn.epoch}:${requestKey}`;
      const pending = this.inflight.get(inflightKey);
      if (!pending) return;
      if (pending.connectionEpoch !== conn.epoch) return;
      if (typeof msg.sessionId === 'string' && msg.sessionId !== pending.sessionId) return;

      clearTimeout(pending.timer);
      this.inflight.delete(inflightKey);
      this.onActivity?.();

      const status =
        msg.status === 'accepted' || msg.status === 'rejected' || msg.status === 'uncertain'
          ? msg.status
          : 'uncertain';
      const defaultMsg =
        status === 'accepted'
          ? `已发送到 ${pending.hostKind === 'cindy' ? 'Cindy' : pending.hostKind} · ${pending.label}（已排队）。`
          : status === 'rejected'
            ? '宿主拒绝了本次投递，消息未发出。'
            : '投递结果未知，请先查看对应 Cindy 对话，请勿重复发送。';
      const message =
        typeof msg.message === 'string' && msg.message.trim()
          ? String(sanitizeDiagnosticValue(msg.message.trim())).slice(0, 300)
          : defaultMsg;
      const result: AgentBridgeDispatchResult = {
        ok: status === 'accepted',
        status,
        requestKey: pending.requestKey,
        sessionId: pending.sessionId,
        label: pending.label,
        hostKind: pending.hostKind,
        message,
        ...(typeof msg.code === 'string' && msg.code.trim()
          ? { code: msg.code.trim().slice(0, 64) }
          : {}),
      };
      this.log(
        status === 'accepted' ? 'info' : status === 'rejected' ? 'warn' : 'error',
        `派发回执（${pending.requestKey}）→ ${pending.label}：${status}${result.code ? ` (${result.code})` : ''}`,
        pending.projectKey
      );
      this.recordOutcome(pending, status, result);
      pending.resolve(result);
    }
  }

  private resolveRegisteredProjectKey(rawKey: unknown, rawPath: unknown): string | undefined {
    if (typeof rawKey === 'string' && rawKey.trim()) {
      try {
        return this.registry.resolve(rawKey.trim()).key;
      } catch {
        return undefined;
      }
    }
    if (typeof rawPath === 'string' && rawPath.trim()) {
      try {
        const canonical = fs.realpathSync.native(path.resolve(rawPath.trim()));
        const matched = this.registry.list().find((item) => item.valid && item.path === canonical);
        return matched?.key;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  private recordOutcome(
    item: InflightDispatch,
    status: 'accepted' | 'rejected' | 'uncertain',
    result: AgentBridgeDispatchResult
  ): void {
    const dedupId = `${item.connectionEpoch}:${item.requestKey}`;
    this.recentRequests.set(dedupId, {
      connectionEpoch: item.connectionEpoch,
      sessionId: item.sessionId,
      projectKey: item.projectKey,
      status,
      recordedAt: this.now(),
      result,
    });
    this.pruneRecentRequests();
  }

  private pruneRecentRequests(): void {
    const cutoff = this.now() - REQUEST_KEY_DEDUP_TTL_MS;
    for (const [key, rec] of this.recentRequests.entries()) {
      if (rec.status !== 'inflight' && rec.recordedAt < cutoff) {
        this.recentRequests.delete(key);
      }
    }
    while (this.recentRequests.size > MAX_RECENT_REQUEST_KEYS) {
      const oldest = this.recentRequests.keys().next().value;
      if (!oldest) break;
      this.recentRequests.delete(oldest);
    }
  }

  private writeJson(socket: net.Socket, payload: Record<string, unknown>): void {
    if (socket.destroyed) return;
    try {
      socket.write(`${JSON.stringify(payload)}\n`);
    } catch {
      // Ignore write errors on closing sockets.
    }
  }
}
