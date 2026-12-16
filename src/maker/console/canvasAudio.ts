import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isIP } from 'node:net';
import { isPrivateIpAddress } from '../svgEditor/videoMedia.js';
import { randomUUID } from 'node:crypto';
import type {
  CanvasAudioEdit,
  CanvasAudioSegment,
  CanvasAudioWord,
} from '../../../packages/maker-canvas/src/contracts.js';
import { readImageDimensions } from '../canvas/imageDimensions.js';
import type { AudioProgress, AudioReceipt, AudioScope, MakerCanvasFiles } from '../canvas/files.js';
import type { MakerTapAuth } from '../types.js';
import {
  getMakerEndpoints,
  getMakerEnvironment,
  requireMakerEndpoint,
  type MakerEnvironment,
} from '../config.js';
import { identifyMakerProject } from '../server/identify.js';
import { loadJwt, loadProjectConfig, loadTapAuth } from '../storage.js';
import { getUserIdFromMakerJwt } from '../auth/jwt.js';
import { requestTapAuthWithPat } from '../auth/patTap.js';
import { ConsoleError } from './types.js';

const execFileAsync = promisify(execFile);

export const SEED_AUDIO_MODEL = 'doubao-seed-audio-1-5-261128';

const GATEWAY_MAX_INLINE_MEDIA_BYTES = Math.floor(4.5 * 1024 * 1024);
const GATEWAY_MAX_VOICE_FILE_BYTES = 10 * 1024 * 1024;
const GATEWAY_MAX_USER_DATA_FILE_BYTES = 50 * 1024 * 1024;
const GATEWAY_JOB_POLL_TIMEOUT_MS = 12.5 * 60 * 1000;
const GATEWAY_JOB_POLL_INTERVAL_MS = 2000;
const GATEWAY_MAX_CONSECUTIVE_POLL_ERRORS = 15;
const ARTIFACT_MAX_AUDIO_BYTES = 40 * 1024 * 1024;
const ARTIFACT_MAX_VIDEO_BYTES = 150 * 1024 * 1024;

export interface AudioGatewayContext {
  gatewayBaseUrl: string;
  env: MakerEnvironment;
  projectId: string;
  userId: string;
  tapAuth: MakerTapAuth;
}

const SEGMENT_COLORS = ['#a855f7', '#3b82f6', '#f59e0b', '#06b6d4', '#10b981', '#ec4899'];

export interface PresetVoiceItem {
  id: string;
  name: string;
  voiceUri: string;
  description: string;
  tags: string[];
}

export const SEED_AUDIO_PRESET_VOICES: PresetVoiceItem[] = [
  {
    id: 'zh_female_vv_uranus_bigtts',
    name: '清亮女主 · VV',
    voiceUri: 'speaker://zh_female_vv_uranus_bigtts',
    description: '自然清亮、富有表现力的年轻女声，适合剧情女主与引导旁白',
    tags: ['女声', '青年', '零槽位'],
  },
  {
    id: 'zh_male_m191_uranus_bigtts',
    name: '沉稳男声 · 战术指挥',
    voiceUri: 'speaker://zh_male_m191_uranus_bigtts',
    description: '低沉冷静的青年男性声线，适合战术指令与旁白',
    tags: ['男声', '沉稳', '零槽位'],
  },
  {
    id: 'zh_female_xiaohe_uranus_bigtts',
    name: '明快少女 · 战斗伙伴',
    voiceUri: 'speaker://zh_female_xiaohe_uranus_bigtts',
    description: '明快有活力的少女声线，适合技能喊招与同伴互动',
    tags: ['女声', '活力', '零槽位'],
  },
  {
    id: 'zh_male_taocheng_uranus_bigtts',
    name: '阳光男声 · 主角',
    voiceUri: 'speaker://zh_male_taocheng_uranus_bigtts',
    description: '阳光自然的青年男声，适合动作游戏主角与大招喊话',
    tags: ['男声', '热血', '零槽位'],
  },
  {
    id: 'zh_male_ruyayichen_uranus_bigtts',
    name: '儒雅男声 · 剧情旁白',
    voiceUri: 'speaker://zh_male_ruyayichen_uranus_bigtts',
    description: '温和厚重的叙事男声，适合世界观开场与 Boss 独白',
    tags: ['男声', '叙事', '零槽位'],
  },
];

function missingAudioTool(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

function audioToolHint(tools: string[]): string {
  return (
    '找不到 ' + tools.join('、') + '。请安装 FFmpeg，将其 bin 目录加入 PATH，重启制造工作台后重试。'
  );
}

export interface AudioProbeResult {
  duration: number;
  sampleRate?: number;
  lufs?: number;
  peaks: number[];
  probeWarning?: string;
}

/** Probe duration, sample rate, approximate LUFS and 96 real waveform peaks via ffprobe + ffmpeg. */
export async function probeAudioFile(filePath: string, peakCount = 96): Promise<AudioProbeResult> {
  let duration = 0;
  const missingTools: string[] = [];
  let sampleRate: number | undefined;
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration:stream=sample_rate',
        '-of',
        'json',
        filePath,
      ],
      { maxBuffer: 2 * 1024 * 1024 }
    );
    const parsed = JSON.parse(stdout || '{}') as {
      format?: { duration?: string };
      streams?: Array<{ sample_rate?: string }>;
    };
    duration = Number(parsed.format?.duration || 0) || 0;
    const sr = Number(parsed.streams?.[0]?.sample_rate || 44100);
    if (Number.isFinite(sr) && sr > 0) sampleRate = sr;
  } catch (error) {
    if (missingAudioTool(error)) missingTools.push('ffprobe');
  }

  let peaks: number[] = [];
  let lufs: number | undefined;
  try {
    const { stdout } = await execFileAsync(
      'ffmpeg',
      ['-v', 'error', '-i', filePath, '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
    );
    const buf = stdout as unknown as Buffer;
    const sampleCount = Math.floor(buf.length / 4);
    if (sampleCount > 0) {
      if (!duration) duration = sampleCount / 8000;
      const bucket = Math.max(1, Math.floor(sampleCount / peakCount));
      let sumSq = 0;
      for (let i = 0; i < peakCount; i++) {
        const start = i * bucket;
        const end = Math.min(sampleCount, start + bucket);
        let peak = 0;
        for (let j = start; j < end; j++) {
          const val = buf.readFloatLE(j * 4);
          const abs = Math.abs(val);
          if (abs > peak) peak = abs;
          sumSq += val * val;
        }
        peaks.push(Number(Math.min(1, peak).toFixed(3)));
      }
      const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
      lufs =
        rms > 1e-6
          ? Number(Math.max(-60, Math.min(0, 20 * Math.log10(rms) - 0.7)).toFixed(1))
          : -16;
    }
  } catch (error) {
    if (missingAudioTool(error)) missingTools.push('ffmpeg');
    peaks = [];
  }
  const maxPeak = Math.max(0.05, ...peaks);
  peaks = peaks.map((p) => Number(Math.min(1, p / maxPeak).toFixed(3)));
  return {
    ...(missingTools.length ? { probeWarning: audioToolHint(missingTools) } : {}),
    duration: Number(duration.toFixed(2)),
    sampleRate,
    lufs,
    peaks,
  };
}

/** Parse explicit timeline brackets like `[0-3s] 雷电蓄力` or `[0.0s:2.5s] 蓄力`. */
export function parseSegmentsFromPrompt(prompt: string, duration: number): CanvasAudioSegment[] {
  if (!prompt) return [];
  const regex = /\[\s*(\d+(?:\.\d+)?)\s*s?\s*[-–~:]\s*(\d+(?:\.\d+)?)\s*s?\s*\]\s*([^[\n\r]+)/g;
  const result: CanvasAudioSegment[] = [];
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(prompt)) !== null) {
    const start = Math.max(0, Number(match[1]));
    const end = Math.min(duration > 0 ? duration : 999, Number(match[2]));
    const rawLabel = match[3].replace(/[。；;，,]+$/, '').trim();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    result.push({
      id: randomUUID(),
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      label: rawLabel.slice(0, 24) || `分段 ${idx + 1}`,
      color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
      note: rawLabel.length > 24 ? rawLabel.slice(0, 120) : undefined,
    });
    idx++;
  }
  return result;
}

/** Parse SRT text into segments. */
export function parseSegmentsFromSrt(srt: string): CanvasAudioSegment[] {
  if (!srt?.trim()) return [];
  const blocks = srt.trim().split(/\r?\n\r?\n/);
  const result: CanvasAudioSegment[] = [];
  const toSec = (ts: string) => {
    const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number('0.' + m[4]);
  };
  blocks.forEach((block, idx) => {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const timeLine = lines.find((l) => l.includes('-->'));
    if (!timeLine) return;
    const [s, e] = timeLine.split('-->');
    const start = toSec(s);
    const end = toSec(e);
    const textIdx = lines.indexOf(timeLine);
    const caption = lines
      .slice(textIdx + 1)
      .join('\n')
      .trim();
    if (end > start) {
      result.push({
        id: randomUUID(),
        start,
        end,
        label: caption.slice(0, 22) || `对白 ${idx + 1}`,
        color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
        note: caption,
      });
    }
  });
  return result;
}

export function parseWordsFromJsonl(jsonl: string): CanvasAudioWord[] {
  if (!jsonl?.trim()) return [];
  const words: CanvasAudioWord[] = [];
  for (const line of jsonl.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed) as {
        char?: string;
        word?: string;
        start?: number;
        end?: number;
      };
      const ch = obj.char ?? obj.word;
      if (typeof ch === 'string' && typeof obj.start === 'number' && typeof obj.end === 'number') {
        words.push({ char: ch, start: obj.start, end: obj.end });
      }
    } catch {
      // skip invalid line
    }
  }
  return words;
}

/** Probe audio and derive timeline segments strictly from API-returned SRT subtitles. */
export async function analyzeAudioSegments(options: {
  filePath: string;
  title?: string;
  prompt?: string;
  srt?: string;
  category?: string;
  semantic?: boolean;
}): Promise<{ segments: CanvasAudioSegment[]; probe: AudioProbeResult; source?: string }> {
  const probe = await probeAudioFile(options.filePath, 96);
  const dur = probe.duration;
  if (!dur) return { segments: [], probe };

  // Only render colored timeline segments when backed by accurate API-returned subtitles (SRT).
  // Never guess from prompt regex, local LLM, or waveform amplitude heuristics.
  const fromSrt = parseSegmentsFromSrt(options.srt || '');
  if (fromSrt.length >= 1) return { segments: fromSrt, probe, source: '字幕' };

  return { segments: [], probe };
}

interface AudioTimeline {
  segments?: CanvasAudioSegment[];
  words?: CanvasAudioWord[];
  srt?: string;
  sourceSrt?: string;
}

/** Map every timed track from source seconds to the exported clip's clock. */
function editTimeline(source: AudioTimeline, edit: CanvasAudioEdit) {
  const from = Math.max(0, edit.trimStart || 0);
  const to = edit.trimEnd && edit.trimEnd > from ? edit.trimEnd : Infinity;
  const speed = Math.max(0.5, Math.min(2, edit.speed || 1));
  const map = <T extends { start: number; end: number }>(items: T[]): T[] =>
    items.flatMap((item) => {
      const start = Math.round(((Math.max(from, item.start) - from) / speed) * 1000) / 1000;
      const end = Math.round(((Math.min(to, item.end) - from) / speed) * 1000) / 1000;
      return end > start ? [{ ...item, start, end }] : [];
    });
  const stamp = (seconds: number) => {
    const ms = Math.round(seconds * 1000);
    return (
      [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':') +
      ',' +
      String(ms % 1000).padStart(3, '0')
    );
  };
  const subtitles = (text?: string) => {
    if (!text || (!from && to === Infinity && speed === 1)) return text;
    return map(parseSegmentsFromSrt(text))
      .map((cue, i) =>
        [String(i + 1), stamp(cue.start) + ' --> ' + stamp(cue.end), cue.note || cue.label].join(
          '\n'
        )
      )
      .join('\n\n');
  };
  return {
    segments: map(source.segments || []),
    words: map(source.words || []),
    srt: subtitles(source.srt),
    sourceSrt: subtitles(source.sourceSrt),
  };
}

/** Apply non-destructive edit parameters with ffmpeg and produce a baked MP3 file. */
export async function renderEditedAudio(
  inputFile: string,
  edit: CanvasAudioEdit & { normalizeLufs?: boolean }
): Promise<Buffer> {
  const tmpOut = path.join(os.tmpdir(), `maker-audio-edit-${randomUUID()}.mp3`);
  try {
    const args: string[] = ['-y', '-v', 'error'];
    const trimStart = typeof edit.trimStart === 'number' && edit.trimStart > 0 ? edit.trimStart : 0;
    const trimEnd = typeof edit.trimEnd === 'number' && edit.trimEnd > trimStart ? edit.trimEnd : 0;
    if (trimStart > 0) args.push('-ss', trimStart.toFixed(3));
    if (trimEnd > trimStart) args.push('-to', trimEnd.toFixed(3));
    args.push('-i', inputFile);

    const filters: string[] = [];
    const probe = await probeAudioFile(inputFile, 8);
    const clipDuration =
      trimEnd > trimStart ? trimEnd - trimStart : Math.max(0.1, (probe.duration || 1) - trimStart);

    const speed = typeof edit.speed === 'number' && Number.isFinite(edit.speed) ? edit.speed : 1;
    if (speed !== 1) {
      const clamped = Math.max(0.5, Math.min(2.0, speed));
      filters.push(`atempo=${clamped.toFixed(3)}`);
    }
    const effectiveDur = clipDuration / Math.max(0.5, Math.min(2.0, speed));

    const fadeIn =
      typeof edit.fadeIn === 'number' && edit.fadeIn > 0
        ? Math.min(effectiveDur * 0.45, edit.fadeIn)
        : 0;
    const fadeOut =
      typeof edit.fadeOut === 'number' && edit.fadeOut > 0
        ? Math.min(effectiveDur * 0.45, edit.fadeOut)
        : 0;
    if (fadeIn > 0) filters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
    if (fadeOut > 0) {
      const fadeOutStart = Math.max(0, effectiveDur - fadeOut);
      filters.push(`afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`);
    }
    const gainDb =
      typeof edit.gainDb === 'number' && Number.isFinite(edit.gainDb) ? edit.gainDb : 0;
    if (Math.abs(gainDb) > 0.1) {
      filters.push(`volume=${gainDb.toFixed(1)}dB`);
    }
    if (edit.normalizeLufs) {
      filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');
    }
    if (filters.length) {
      args.push('-af', filters.join(','));
    }
    args.push('-codec:a', 'libmp3lame', '-b:a', '192k', tmpOut);
    try {
      await execFileAsync('ffmpeg', args, { maxBuffer: 10 * 1024 * 1024 });
    } catch (error) {
      if (missingAudioTool(error)) throw new ConsoleError(audioToolHint(['ffmpeg']), 503);
      throw error;
    }
    return fs.readFileSync(tmpOut);
  } finally {
    try {
      fs.unlinkSync(tmpOut);
    } catch {
      // ignore cleanup error
    }
  }
}

function requireAudioVideoUrl(value: unknown): string {
  const message =
    '视频配声和翻配需要公网 HTTPS 视频 URL，请传 videoUrl 或连接有 CDN 地址的视频卡。';
  if (typeof value !== 'string' || !value.toLowerCase().startsWith('https://'))
    throw new ConsoleError(message, 400);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConsoleError(message, 400);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    parsed.username ||
    parsed.password ||
    (isIP(host)
      ? isPrivateIpAddress(host)
      : !host.includes('.') || /\.(localhost|internal|local)$/.test(host))
  ) {
    throw new ConsoleError(message, 400);
  }
  return parsed.href;
}

export function validateArtifactUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConsoleError('音频产物下载地址格式无效。', 502);
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    raw.length > 4096 ||
    !(host === 'volces.com' || host.endsWith('.volces.com'))
  ) {
    throw new ConsoleError('音频产物下载地址不在受信任域名白名单内。', 502);
  }
  return url;
}

async function fetchBuffer(
  url: string,
  timeoutMs = 120_000,
  maxBytes = ARTIFACT_MAX_AUDIO_BYTES
): Promise<Buffer> {
  validateArtifactUrl(url);
  const res = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new ConsoleError(`下载音频产物失败 (${res.status})。`, 502);
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await res.body?.cancel();
    throw new ConsoleError('下载音频产物超出允许体积上限。', 502);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > maxBytes) {
    throw new ConsoleError('下载音频产物超出允许体积上限。', 502);
  }
  return bytes;
}

async function fetchText(url: string, timeoutMs = 30_000): Promise<string> {
  validateArtifactUrl(url);
  const res = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) return '';
  return res.text();
}

function redactGatewaySecrets(message: string, auth: MakerTapAuth): string {
  let out = message;
  for (const secret of [auth.mac_key, auth.kid]) {
    if (secret) out = out.split(secret).join('[已隐藏]');
  }
  return out;
}

function normalizeUploadMimeType(mimeType: string): string {
  const clean = mimeType.split(';')[0].trim().toLowerCase();
  if (clean === 'audio/mpeg') return 'audio/mp3';
  if (clean === 'audio/x-m4a') return 'audio/m4a';
  if (clean === 'image/jpg') return 'image/jpeg';
  return clean || 'application/octet-stream';
}

function sanitizeAsciiFileName(filePath: string): string {
  const base = path
    .basename(filePath)
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (base || 'media').slice(0, 120);
}

interface AudioGatewayErrorBody {
  code?: string;
  message?: string;
  requestId?: string;
  operationNotStarted?: boolean;
  error?: { code?: string; message?: string };
}

function gatewayError(
  body: AudioGatewayErrorBody,
  status: number,
  fallback: string,
  auth: MakerTapAuth
): ConsoleError {
  const code = body.code || body.error?.code;
  const rawMessage = body.message || body.error?.message || '';
  const hints: Record<string, string> = {
    AUDIO_V15_DISABLED: '当前服务端环境未开启豆包 Seed Audio 1.5 云端音频接口。',
    INSUFFICIENT_CREDITS: '积分余额不足，请充值后重试。',
    USER_BLACKLISTED: '账号已受限，无法使用本地开发工具。',
    UNSUPPORTED_MEDIA_URL:
      '音频网关拒绝了素材链接 [UNSUPPORTED_MEDIA_URL]。视频配声或翻配请核对公网 HTTPS 链接及网关版本；音色引用请核对所属项目和环境。',
    VOICE_SLOT_LIMIT_EXCEEDED: '当前项目角色音色槽位已满，请先回收不再使用的音色后再试。',
    RATE_LIMITED: '当前云端音频任务较忙，请稍后重试。',
    STORE_UNAVAILABLE: '服务端任务存储暂不可用，请稍后重试。',
    OPERATION_CONFLICT: '请求幂等冲突，请重新发起生成。',
    INTERRUPTED: '网关等待已超时，请核对原任务和用量。',
    FORBIDDEN: '当前账号无权访问此项目的云端音频能力，请检查登录状态或项目权限。',
    PAYLOAD_TOO_LARGE: '上传或请求的媒体体积超出服务端上限。',
    FILE_NOT_FOUND: '云端音色或素材文件不存在（可能已过期或无权访问）。',
    JOB_NOT_FOUND: '未找到对应的云端音频任务（可能已过期）。',
    RESULT_UNCONFIRMED: '云端音频任务状态暂未确认，请稍后核对后再决定是否重试。',
  };
  const baseMsg =
    (code && hints[code]) ||
    (rawMessage ? redactGatewaySecrets(rawMessage, auth) : `${fallback} (HTTP ${status})`);
  const suffix = code && !hints[code] ? ` [${code}]` : '';
  const reqId = body.requestId ? ` (requestId: ${body.requestId})` : '';
  const httpStatus = status >= 400 && status < 500 ? status : 502;
  return Object.assign(new ConsoleError(baseMsg + suffix + reqId, httpStatus), {
    operationNotStarted: body.operationNotStarted === true,
  });
}

export async function resolveAudioGatewayContext(
  projectRoot: string
): Promise<AudioGatewayContext> {
  const identify = identifyMakerProject({ cwd: projectRoot });
  const resolvedRoot = identify.projectRoot || projectRoot;
  const projectConfig = loadProjectConfig(resolvedRoot);
  const projectId = (projectConfig?.project_id || identify.projectId || '').trim();
  if (!projectId) {
    throw new ConsoleError(
      '当前目录尚未绑定 Maker 项目，请先初始化并绑定项目后再使用云端音频能力。',
      400
    );
  }
  const env = getMakerEnvironment(undefined, resolvedRoot);
  const remoteMcpUrl = requireMakerEndpoint(
    'remoteMcpServerUrl',
    getMakerEndpoints(env).remoteMcpServerUrl,
    env
  ).replace(/\/+$/, '');

  let userId = projectConfig?.user_id?.trim();
  if (!userId) {
    const jwt = loadJwt();
    userId = jwt ? getUserIdFromMakerJwt(jwt) : undefined;
  }
  if (!userId) {
    throw new ConsoleError('无法获取当前账号 user_id，请先重新登录或初始化 Maker 项目。', 401);
  }

  let tapAuth = loadTapAuth();
  if (!tapAuth) {
    try {
      tapAuth = await requestTapAuthWithPat(undefined, env);
    } catch {
      throw new ConsoleError('尚未登录 Maker，请先完成登录后再使用云端音频能力。', 401);
    }
  }

  return {
    gatewayBaseUrl: remoteMcpUrl + '/audio-v15',
    env,
    projectId,
    userId,
    tapAuth,
  };
}

function buildGatewayHeaders(
  ctx: AudioGatewayContext,
  operationId?: string,
  extra?: Record<string, string>
): Record<string, string> {
  return {
    'X-TapTap-Project-Id': ctx.projectId,
    'X-TapTap-User-Id': ctx.userId,
    'X-TapTap-Mac-Token': JSON.stringify({
      kid: ctx.tapAuth.kid,
      mac_key: ctx.tapAuth.mac_key,
    }),
    ...(operationId ? { 'X-TapTap-Operation-Id': operationId } : {}),
    ...(extra || {}),
  };
}

async function fetchAudioGateway(
  ctx: AudioGatewayContext,
  url: string,
  options: {
    method: 'GET' | 'POST' | 'DELETE';
    operationId?: string;
    headers?: Record<string, string>;
    body?: BodyInit;
    timeoutMs: number;
  }
): Promise<{ response: Response; body: Record<string, unknown> }> {
  let refreshed = false;
  for (;;) {
    const response = await fetch(url, {
      method: options.method,
      redirect: 'error',
      headers: buildGatewayHeaders(ctx, options.operationId, options.headers),
      body: options.body,
      signal: AbortSignal.timeout(options.timeoutMs),
    });
    const body = (await response.json().catch(() => ({}))) as AudioGatewayErrorBody &
      Record<string, unknown>;
    if (response.status === 403 && body.code === 'FORBIDDEN' && !refreshed) {
      refreshed = true;
      try {
        ctx.tapAuth = await requestTapAuthWithPat(undefined, ctx.env);
        continue;
      } catch {
        // Fall through and return the original 403 error.
      }
    }
    return { response, body };
  }
}

/** Upload local file to Maker audio-v15 gateway (`purpose=voice` or `purpose=user_data`). */
export async function uploadGatewayFile(
  ctx: AudioGatewayContext,
  filePath: string,
  purpose: 'voice' | 'user_data',
  mimeType: string
): Promise<{ fileId: string; status: string }> {
  // Check the size before reading: a rejected upload should not hold the whole file in memory.
  const limit =
    purpose === 'voice' ? GATEWAY_MAX_VOICE_FILE_BYTES : GATEWAY_MAX_USER_DATA_FILE_BYTES;
  const size = fs.statSync(filePath).size;
  if (size === 0) {
    throw new ConsoleError('上传的媒体文件为空。', 400);
  }
  if (size > limit) {
    throw new ConsoleError(
      purpose === 'voice' ? '音色参考音频不能超过 10MB。' : '参考音视频文件不能超过 50MB。',
      413
    );
  }
  const bytes = fs.readFileSync(filePath);
  const { response, body } = await fetchAudioGateway(
    ctx,
    `${ctx.gatewayBaseUrl}/files?purpose=${encodeURIComponent(purpose)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': normalizeUploadMimeType(mimeType),
        'X-File-Name': sanitizeAsciiFileName(filePath),
      },
      body: new Uint8Array(bytes),
      timeoutMs: 180_000,
    }
  );
  if (!response.ok || typeof body.fileId !== 'string' || !body.fileId) {
    throw gatewayError(
      body as AudioGatewayErrorBody,
      response.status,
      '上传云端音频素材失败',
      ctx.tapAuth
    );
  }
  return {
    fileId: body.fileId,
    status: typeof body.status === 'string' ? body.status : 'active',
  };
}

export async function deleteGatewayFile(
  ctx: AudioGatewayContext,
  fileId: string
): Promise<{ deleted: boolean }> {
  const { response, body } = await fetchAudioGateway(
    ctx,
    `${ctx.gatewayBaseUrl}/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      timeoutMs: 30_000,
    }
  );
  if (!response.ok) {
    throw gatewayError(
      body as AudioGatewayErrorBody,
      response.status,
      '回收音色槽位失败',
      ctx.tapAuth
    );
  }
  return { deleted: true };
}

interface ArkAudioGenResponse {
  id?: string;
  jobId?: string;
  model?: string;
  content?: {
    audios?: Array<{ url?: string; description?: string; type?: string }>;
    video_url?: string;
    video?: { url?: string };
    subtitles?: Array<{ format?: string; url?: string }>;
    subtitles_source?: Array<{ format?: string; url?: string }>;
  };
  usage?: { duration_ms?: number; final_duration_ms?: number };
  _meta?: { credits?: number };
  error?: { code?: string; message?: string };
}

function queryAudioJob(ctx: AudioGatewayContext, jobId: string) {
  return fetchAudioGateway(ctx, ctx.gatewayBaseUrl + '/jobs/' + encodeURIComponent(jobId), {
    method: 'GET',
    timeoutMs: 15_000,
  });
}

function readAudioJobResult(
  ctx: AudioGatewayContext,
  jobId: string,
  response: Response,
  body: Record<string, unknown>
): ArkAudioGenResponse | undefined {
  if (!response.ok) {
    throw gatewayError(
      body as AudioGatewayErrorBody,
      response.status,
      '查询音频任务状态失败',
      ctx.tapAuth
    );
  }
  if (body.jobId !== jobId) throw new ConsoleError('云端回执与原任务不匹配。', 502);
  const status = typeof body.status === 'string' ? body.status : '';
  if (status === 'succeeded') {
    return body as unknown as ArkAudioGenResponse;
  }
  if (status === 'failed') {
    const err = (body.error && typeof body.error === 'object' ? body.error : {}) as {
      code?: string;
      message?: string;
    };
    throw Object.assign(
      gatewayError(
        {
          code: err.code,
          message: err.message,
          requestId: typeof body.requestId === 'string' ? body.requestId : undefined,
        },
        502,
        'Seed Audio 1.5 生成失败',
        ctx.tapAuth
      ),
      // The gateway synthesizes INTERRUPTED for overdue in-flight jobs on GET.
      { terminalFailure: err.code !== 'INTERRUPTED' && err.code !== 'RESULT_UNCONFIRMED' }
    );
  }
  return undefined;
}

async function submitAndPollAudioJob(
  ctx: AudioGatewayContext,
  payload: Record<string, unknown>,
  options: {
    pollIntervalMs?: number;
    timeoutMs?: number;
    progress?: (ids: AudioProgress) => void;
  } = {}
): Promise<ArkAudioGenResponse> {
  const operationId = randomUUID();
  options.progress?.({ operationId, scope: { env: ctx.env, projectId: ctx.projectId } });
  const requestBody = JSON.stringify({
    output_format: 'mp3',
    audio_config: { sample_rate: 44100 },
    ...payload,
  });

  let jobId = '';
  let previousAttemptUnconfirmed = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { response, body } = await fetchAudioGateway(ctx, `${ctx.gatewayBaseUrl}/jobs`, {
        method: 'POST',
        operationId,
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        timeoutMs: 30_000,
      });
      if (
        (response.status === 202 || response.status === 200) &&
        typeof body.jobId === 'string' &&
        body.jobId
      ) {
        jobId = body.jobId;
        options.progress?.({ operationId, jobId });
        break;
      }
      const errBody = body as AudioGatewayErrorBody;
      const retryableUnconfirmed =
        (response.status === 502 || response.status === 503 || response.status === 504) &&
        errBody.operationNotStarted === false;
      if (retryableUnconfirmed && attempt < 2) {
        previousAttemptUnconfirmed = true;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      const decision = previousAttemptUnconfirmed
        ? { ...errBody, operationNotStarted: false }
        : errBody;
      throw gatewayError(decision, response.status, '提交 Seed Audio 1.5 任务失败', ctx.tapAuth);
    } catch (error) {
      if (error instanceof ConsoleError) throw error;
      if (attempt < 2) {
        previousAttemptUnconfirmed = true;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      throw new ConsoleError('连接云端音频网关失败，请检查网络后重试。', 502);
    }
  }

  if (!jobId) {
    throw new ConsoleError('云端音频网关未返回任务 ID。', 502);
  }

  const pollIntervalMs = options.pollIntervalMs ?? GATEWAY_JOB_POLL_INTERVAL_MS;
  const deadline = Date.now() + (options.timeoutMs ?? GATEWAY_JOB_POLL_TIMEOUT_MS);
  let consecutiveErrors = 0;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollIntervalMs));
    try {
      const { response, body } = await queryAudioJob(ctx, jobId);
      if (response.status >= 500) {
        consecutiveErrors += 1;
        if (consecutiveErrors >= GATEWAY_MAX_CONSECUTIVE_POLL_ERRORS) {
          throw gatewayError(
            body as AudioGatewayErrorBody,
            response.status,
            '查询音频任务状态失败',
            ctx.tapAuth
          );
        }
        continue;
      }
      consecutiveErrors = 0;
      const result = readAudioJobResult(ctx, jobId, response, body);
      if (result) return result;
    } catch (error) {
      if (error instanceof ConsoleError) throw error;
      consecutiveErrors += 1;
      if (consecutiveErrors >= GATEWAY_MAX_CONSECUTIVE_POLL_ERRORS) {
        throw new ConsoleError(
          `网络持续异常，无法获取音频任务结果（jobId: ${jobId}）。请恢复网络后重试。`,
          502
        );
      }
    }
  }

  throw new ConsoleError(`音频任务等待超时（jobId: ${jobId}）。请稍后重试。`, 504);
}

async function prepareMediaContentUrl(
  ctx: AudioGatewayContext,
  filePath: string,
  mimeType: string
): Promise<string> {
  const bytes = fs.readFileSync(filePath);
  if (bytes.length > GATEWAY_MAX_INLINE_MEDIA_BYTES) {
    const uploaded = await uploadGatewayFile(ctx, filePath, 'user_data', mimeType);
    return 'file://' + uploaded.fileId;
  }
  return `data:${normalizeUploadMimeType(mimeType)};base64,${bytes.toString('base64')}`;
}

async function prepareAudioImageUrl(ctx: AudioGatewayContext, file: string, mime: string) {
  const dimensions = readImageDimensions(file);
  if (!dimensions)
    throw new ConsoleError('无法读取参考图尺寸，请使用 PNG、JPEG 或 WebP 图片。', 400);
  const { width, height } = dimensions;
  const ratio = width / height;
  if (ratio < 0.4 || ratio > 2.5 || Math.max(width, height) > 6000) {
    throw new ConsoleError('音效参考图宽高比须在 0.4 至 2.5 之间，最长边不能超过 6000 像素。', 400);
  }
  const shortest = Math.min(width, height);
  if (shortest >= 300) return prepareMediaContentUrl(ctx, file, mime);

  // Resize only the request image. The original canvas asset and its version remain authoritative.
  const size = [width, height].map((side) => Math.round((side * 300) / shortest)).join(':');
  try {
    const { stdout } = await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        file,
        '-frames:v',
        '1',
        '-vf',
        'scale=' + size,
        '-c:v',
        'png',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      { encoding: 'buffer', timeout: 30000, maxBuffer: GATEWAY_MAX_INLINE_MEDIA_BYTES }
    );
    return 'data:image/png;base64,' + stdout.toString('base64');
  } catch (error) {
    if (missingAudioTool(error))
      throw Object.assign(new ConsoleError(audioToolHint(['ffmpeg']), 503), {
        operationNotStarted: true,
      });
    throw new ConsoleError(
      '无法缩放音效参考图。请重新选择图片，或使用短边至少 300 像素的图片。',
      400
    );
  }
}

async function checkAudioAvailable(gatewayBaseUrl: string, requireHttpsVideo = false) {
  const response = await fetch(gatewayBaseUrl + '/capabilities', {
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => undefined);
  const state = response?.ok
    ? ((await response.json().catch(() => undefined)) as
        | { enabled?: boolean; protocol?: string; supportsHttpsVideo?: boolean }
        | undefined)
    : undefined;
  if (state?.enabled !== true || state.protocol !== 'audio-v15-v1')
    throw Object.assign(
      new ConsoleError('当前环境未开启 Seed Audio 1.5 或状态未知，未提交。草稿已保留。', 503),
      { operationNotStarted: true }
    );
  if (requireHttpsVideo && state.supportsHttpsVideo !== true)
    throw Object.assign(
      new ConsoleError('当前网关暂未开放视频配声和翻配，未提交任务。请在网关升级后重试。', 503),
      { operationNotStarted: true }
    );
}

export async function checkCharacterAudioAvailable(root: string) {
  const env = getMakerEnvironment(undefined, root);
  const base = requireMakerEndpoint(
    'remoteMcpServerUrl',
    getMakerEndpoints(env).remoteMcpServerUrl,
    env
  ).replace(/\/+$/, '');
  await checkAudioAvailable(base + '/audio-v15');
}
export class CanvasAudioService {
  constructor(
    private readonly files: MakerCanvasFiles,
    private readonly options: {
      pollIntervalMs?: number;
      pollTimeoutMs?: number;
      progress?: (ids: AudioProgress) => void;
    } = {}
  ) {}

  async importAudioBytes(canvasId: string, bytes: Buffer, contentType: string) {
    const saved = await this.files.importAudio(canvasId, bytes, contentType);
    const media = this.files.readMedia(saved.relativePath);
    const { segments, probe } = await analyzeAudioSegments({ filePath: media.file });
    return {
      segments,
      relativePath: saved.relativePath,
      ...probe,
    };
  }

  async probe(assetPath: string) {
    const media = await this.files.loadMedia(assetPath);
    return probeAudioFile(media.file);
  }

  async analyzeSegments(input: {
    assetPath: string;
    title?: string;
    prompt?: string;
    srt?: string;
    category?: string;
    semantic?: boolean;
  }) {
    const media = await this.files.loadMedia(input.assetPath);
    return analyzeAudioSegments({
      filePath: media.file,
      title: input.title,
      prompt: input.prompt,
      srt: input.srt,
      category: input.category,
      semantic: input.semantic,
    });
  }

  async applyEdit(
    canvasId: string,
    input: AudioTimeline & {
      assetPath: string;
      edit: CanvasAudioEdit & { normalizeLufs?: boolean };
    }
  ) {
    const media = await this.files.loadMedia(input.assetPath);
    const outBytes = await renderEditedAudio(media.file, input.edit);
    const saved = await this.files.importAudio(canvasId, outBytes, 'audio/mpeg');
    const newMedia = this.files.readMedia(saved.relativePath);
    const probe = await probeAudioFile(newMedia.file);

    return { relativePath: saved.relativePath, ...probe, ...editTimeline(input, input.edit) };
  }

  /** Unified Seed Audio 1.5 generation: timeline/voice/multi-role, TI2A, TAV2A, Dubbing. */
  async generate(
    canvasId: string,
    input: {
      mode: 'timeline' | 'voice' | 'ti2a' | 'tav2a' | 'dubbing';
      prompt?: string;
      voiceRefs?: Array<{ uri?: string; assetPath?: string; name?: string }>;
      imageAssetPath?: string;
      videoUrl?: string;
      targetLanguage?: string;
      glossaries?: Array<{ source: string; target: string }>;
      includeSubtitles?: boolean;
      category?: string;
    }
  ) {
    const videoUrl =
      input.mode === 'tav2a' || input.mode === 'dubbing'
        ? requireAudioVideoUrl(input.videoUrl)
        : undefined;
    const ctx = await resolveAudioGatewayContext(this.files.root);
    const pollOptions = {
      progress: this.options.progress,
      pollIntervalMs: this.options.pollIntervalMs,
      timeoutMs: this.options.pollTimeoutMs,
    };
    const content: Array<Record<string, unknown>> = [];

    if (videoUrl) {
      await checkAudioAvailable(ctx.gatewayBaseUrl, true);
      content.push({
        type: 'video_url',
        role: input.mode === 'dubbing' ? 'dubbing_video' : 'reference_video',
        video_url: { url: videoUrl },
      });
    }
    if (input.mode === 'dubbing') {
      const resp = await submitAndPollAudioJob(
        ctx,
        {
          content,
          include: ['video_url'],
          dubbing_config: {
            target_language: input.targetLanguage || 'en',
            dialogue_enhancement: 'medium',
            ...(input.glossaries?.length ? { glossaries: input.glossaries } : {}),
          },
        },
        pollOptions
      );
      return this.materializeSeedAudioResult(canvasId, resp, 'dubbing', input.prompt || '');
    }

    if (input.mode === 'ti2a') {
      if (!input.imageAssetPath) throw new ConsoleError('看图生音需要连接一张图片卡。', 400);
      const imgMedia = await this.files.loadMedia(input.imageAssetPath);
      const imageUrl = await prepareAudioImageUrl(ctx, imgMedia.file, imgMedia.type);
      content.push({
        type: 'image_url',
        role: 'reference_image',
        image_url: { url: imageUrl },
      });
    }

    for (const ref of input.voiceRefs || []) {
      if (ref.uri) {
        content.push({
          type: 'audio_url',
          role: 'reference_audio',
          audio_url: { url: ref.uri },
        });
      } else if (ref.assetPath) {
        const audMedia = await this.files.loadMedia(ref.assetPath);
        const audioUrl = await prepareMediaContentUrl(ctx, audMedia.file, audMedia.type);
        content.push({
          type: 'audio_url',
          role: 'reference_audio',
          audio_url: { url: audioUrl },
        });
      }
    }

    if (input.prompt?.trim()) {
      content.push({ type: 'text', text: input.prompt.trim() });
    }
    if (!content.length) throw new ConsoleError('请填写提示词或连接参考素材。', 400);

    const include: string[] = [];
    if (input.mode === 'tav2a') include.push('video_url');

    const resp = await submitAndPollAudioJob(
      ctx,
      {
        content,
        ...(include.length ? { include } : {}),
      },
      pollOptions
    );
    return this.materializeSeedAudioResult(canvasId, resp, input.mode, input.prompt || '');
  }

  private async materializeSeedAudioResult(
    canvasId: string,
    resp: ArkAudioGenResponse,
    mode: string,
    prompt: string
  ) {
    try {
      return await this.importSeedResult(canvasId, resp, mode, prompt);
    } catch {
      throw new ConsoleError('云端音频已返回生成结果，本地下载或导入未完成。请核对原产物。', 502);
    }
  }

  private async importSeedResult(
    canvasId: string,
    resp: ArkAudioGenResponse,
    mode: string,
    prompt: string
  ) {
    const audioUrl = resp.content?.audios?.[0]?.url;
    if (!audioUrl) throw new ConsoleError('模型未返回音频结果。', 502);
    const audioBytes = await fetchBuffer(audioUrl, 120_000, ARTIFACT_MAX_AUDIO_BYTES);
    const savedAudio = await this.files.importAudio(canvasId, audioBytes, 'audio/mpeg');
    const audioMedia = this.files.readMedia(savedAudio.relativePath);
    const probe = await probeAudioFile(audioMedia.file);

    let videoRelativePath: string | undefined;
    const remoteVideoUrl = resp.content?.video_url || resp.content?.video?.url;
    if (remoteVideoUrl) {
      const vidBytes = await fetchBuffer(remoteVideoUrl, 300_000, ARTIFACT_MAX_VIDEO_BYTES);
      const savedVid = await this.files.importVideo(canvasId, vidBytes, 'video/mp4');
      videoRelativePath = savedVid.relativePath;
    }

    let srt = '';
    let words: CanvasAudioWord[] = [];
    for (const sub of resp.content?.subtitles || []) {
      if (!sub.url) continue;
      if (sub.format === 'srt') srt = await fetchText(sub.url);
      if (sub.format === 'jsonl') words = parseWordsFromJsonl(await fetchText(sub.url));
    }
    let sourceSrt = '';
    for (const sub of resp.content?.subtitles_source || []) {
      if (sub.format === 'srt' && sub.url) sourceSrt = await fetchText(sub.url);
    }

    const { segments } = await analyzeAudioSegments({
      filePath: audioMedia.file,
      prompt,
      srt,
      category: mode,
    });

    return {
      relativePath: savedAudio.relativePath,
      videoRelativePath,
      ...probe,
      srt: srt || undefined,
      sourceSrt: sourceSrt || undefined,
      words: words.length ? words : undefined,
      segments,
      model: resp.model || SEED_AUDIO_MODEL,
      usage: resp.usage,
      ...(typeof resp._meta?.credits === 'number' ? { credits: resp._meta.credits } : {}),
    };
  }

  /** Seed Audio 1.5 native stem separation (role=separate_audio). */
  async separate(
    canvasId: string,
    input: {
      assetPath: string;
      prompt?: string;
    }
  ) {
    const ctx = await resolveAudioGatewayContext(this.files.root);
    const media = await this.files.loadMedia(input.assetPath);
    const audioUrl = await prepareMediaContentUrl(ctx, media.file, media.type);
    const content: Array<Record<string, unknown>> = [
      {
        type: 'audio_url',
        role: 'separate_audio',
        audio_url: { url: audioUrl },
      },
    ];
    if (input.prompt?.trim()) {
      content.push({ type: 'text', text: input.prompt.trim() });
    } else {
      content.push({
        type: 'text',
        text: '请将该音频拆分为独立的人声轨、音效与环境声轨、背景音乐轨。',
      });
    }
    const resp = await submitAndPollAudioJob(
      ctx,
      { content },
      {
        pollIntervalMs: this.options.pollIntervalMs,
        timeoutMs: this.options.pollTimeoutMs,
        progress: this.options.progress,
      }
    );
    try {
      return await this.importStems(canvasId, resp);
    } catch {
      throw new ConsoleError('云端音频已返回分轨结果，本地下载或导入未完成。请核对原产物。', 502);
    }
  }

  private async importStems(canvasId: string, resp: ArkAudioGenResponse) {
    const rawAudios = resp.content?.audios || [];
    if (!rawAudios.length) throw new ConsoleError('分轨未返回独立音轨。', 502);

    const stems: Array<
      AudioProbeResult & {
        relativePath: string;
        stemType: 'speaker' | 'sfx' | 'bgm';
        description: string;
      }
    > = [];
    for (const item of rawAudios) {
      if (!item.url) continue;
      const bytes = await fetchBuffer(item.url, 120_000, ARTIFACT_MAX_AUDIO_BYTES);
      const saved = await this.files.importAudio(canvasId, bytes, 'audio/mpeg');
      const local = this.files.readMedia(saved.relativePath);
      const probe = await probeAudioFile(local.file);
      const rawType = String(item.type || 'sfx').toLowerCase();
      const stemType: 'speaker' | 'sfx' | 'bgm' =
        rawType === 'speaker' || rawType === 'voice' || rawType === 'vocal'
          ? 'speaker'
          : rawType === 'bgm' || rawType === 'music'
            ? 'bgm'
            : 'sfx';
      stems.push({
        relativePath: saved.relativePath,
        stemType,
        description: item.description || `${stemType} 音轨`,
        ...probe,
      });
    }
    return {
      stems,
      usage: resp.usage,
      model: resp.model || SEED_AUDIO_MODEL,
      ...(typeof resp._meta?.credits === 'number' ? { credits: resp._meta.credits } : {}),
    };
  }

  async recoverJob(canvasId: string, action: unknown, receipt: AudioReceipt, jobId: string) {
    const ctx = await resolveAudioGatewayContext(this.files.root);
    if (
      receipt.scope &&
      (receipt.scope.env !== ctx.env || receipt.scope.projectId !== ctx.projectId)
    )
      throw new ConsoleError('请切回原环境和项目核对该音频任务。', 409);
    const { response, body } = await queryAudioJob(ctx, jobId);
    const result = readAudioJobResult(ctx, jobId, response, body);
    if (!result) return undefined;
    if (action === 'separate') return this.importStems(canvasId, result);
    const draft = receipt.draft;
    const snapshot = receipt.snapshot as { dialogueText?: string } | undefined;
    return {
      ...(await this.materializeSeedAudioResult(
        canvasId,
        result,
        draft?.mode || 'timeline',
        draft?.prompt || snapshot?.dialogueText || ''
      )),
      generatedSnapshot: receipt.snapshot,
      draft,
    };
  }

  async registerVoice(assetPath: string, scope?: AudioScope) {
    const ctx = await resolveAudioGatewayContext(this.files.root);
    const media = await this.files.loadMedia(assetPath);
    if (scope && (ctx.env !== scope.env || ctx.projectId !== scope.projectId))
      throw new ConsoleError('项目或环境已切换，请重新定声。', 409);
    const { fileId, status } = await uploadGatewayFile(ctx, media.file, 'voice', media.type);
    return { env: ctx.env, projectId: ctx.projectId, fileId, voiceUri: 'file://' + fileId, status };
  }

  async deleteVoice(fileId: string) {
    const ctx = await resolveAudioGatewayContext(this.files.root);
    return deleteGatewayFile(ctx, fileId);
  }

  /** Export audio card(s) to project assets/audio/{category}/ with optional edit/LUFS + sidecar SRT/JSONL/manifest. */
  async exportToProject(input: {
    items: Array<{
      generatedSnapshot?: {
        characterId: string;
        characterName: string;
        sceneTag: string;
        dialogueText: string;
      };
      title: string;
      assetPath: string;
      category?: string;
      edit?: CanvasAudioEdit;
      segments?: CanvasAudioSegment[];
      srt?: string;
      words?: CanvasAudioWord[];
    }>;
    normalizeLufs?: boolean;
  }) {
    if (!input.items?.length) throw new ConsoleError('没有可导出的音频卡片。', 400);
    const exported: Array<{ title: string; relativePath: string; sidecars: string[] }> = [];

    for (const item of input.items) {
      const media = await this.files.loadMedia(item.assetPath);
      const subDir = ['sfx', 'voice', 'bgm', 'scene', 'stem'].includes(String(item.category))
        ? String(item.category)
        : 'sfx';
      const safeName =
        (item.title || 'audio')
          .replace(/[\\/:*?"<>|\s]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 48) || 'audio';

      // UrhoX reads M4A bytes as raw PCM. Export them through the same MP3 encoder as edits.
      const needsProcess =
        media.type === 'audio/mp4' ||
        Boolean(input.normalizeLufs) ||
        Boolean(
          item.edit &&
            ((item.edit.trimStart && item.edit.trimStart > 0) ||
              (item.edit.trimEnd && item.edit.trimEnd > 0) ||
              (item.edit.fadeIn && item.edit.fadeIn > 0) ||
              (item.edit.fadeOut && item.edit.fadeOut > 0) ||
              (item.edit.gainDb && Math.abs(item.edit.gainDb) > 0.1) ||
              (item.edit.speed && item.edit.speed !== 1))
        );

      const bytes = needsProcess
        ? await renderEditedAudio(media.file, {
            ...(item.edit || {}),
            normalizeLufs: input.normalizeLufs,
          })
        : fs.readFileSync(media.file);

      const ext = needsProcess ? '.mp3' : path.extname(media.file) || '.mp3';
      const timeline = editTimeline(item, item.edit || {});
      const parts = [{ ext, bytes }];
      if (timeline.srt?.trim()) parts.push({ ext: '.srt', bytes: Buffer.from(timeline.srt) });
      if (timeline.words.length)
        parts.push({
          ext: '.jsonl',
          bytes: Buffer.from(timeline.words.map((word) => JSON.stringify(word)).join('\n') + '\n'),
        });
      const result = await this.files.exportAudioAsset(subDir, safeName, parts, {
        title: item.title,
        category: subDir,
        loop: Boolean(item.edit?.loop),
        gainDb: item.edit?.gainDb ?? 0,
        syncOffsetMs: item.edit?.syncOffsetMs ?? 0,
        segments: timeline.segments,
        ...(item.generatedSnapshot
          ? {
              characterId: item.generatedSnapshot.characterId,
              characterName: item.generatedSnapshot.characterName,
              sceneTag: item.generatedSnapshot.sceneTag,
              dialogueText: item.generatedSnapshot.dialogueText,
            }
          : {}),
      });
      exported.push({ title: item.title, ...result });
    }
    const manifestPath = 'assets/audio/audio-manifest.json';
    return { exported, manifestPath };
  }
}
