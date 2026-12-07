import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  CanvasAudioEdit,
  CanvasAudioSegment,
  CanvasAudioWord,
} from '../../../packages/maker-canvas/src/contracts.js';
import type { MakerCanvasFiles } from '../canvas/files.js';
import { resolveAudioConnection, SEED_AUDIO_MODEL } from './visionSettings.js';
import { ConsoleError } from './types.js';

const execFileAsync = promisify(execFile);

type ArkConnection = ReturnType<typeof resolveAudioConnection>;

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
    id: 'zh_male_M392_conversation_wvae_bigtts',
    name: '沉稳男声 · 战术指挥',
    voiceUri: 'speaker://zh_male_M392_conversation_wvae_bigtts',
    description: '低沉冷静的青年男性声线，适合战术指令与旁白',
    tags: ['男声', '沉稳', '零槽位'],
  },
  {
    id: 'zh_female_shuangkuaisisi_moon_bigtts',
    name: '爽快少女 · 战斗伙伴',
    voiceUri: 'speaker://zh_female_shuangkuaisisi_moon_bigtts',
    description: '明快有活力的少女声线，适合技能喊招与同伴互动',
    tags: ['女声', '活力', '零槽位'],
  },
  {
    id: 'zh_male_yangguangqingnian_moon_bigtts',
    name: '热血少年 · 主角',
    voiceUri: 'speaker://zh_male_yangguangqingnian_moon_bigtts',
    description: '阳光热血的青年男声，适合动作游戏主角与大招喊话',
    tags: ['男声', '热血', '零槽位'],
  },
  {
    id: 'zh_male_yuanboxiaoshu_moon_bigtts',
    name: '渊博老者 · 剧情旁白',
    voiceUri: 'speaker://zh_male_yuanboxiaoshu_moon_bigtts',
    description: '厚重沧桑的叙事男声，适合世界观开场与 Boss 独白',
    tags: ['男声', '厚重', '零槽位'],
  },
];

/** Resolve optional OpenAI-compatible chat gateway from environment for semantic segment labeling. */
function resolveSegmentLlmConfig(): { baseUrl: string; apiKey: string; model: string } | undefined {
  const baseUrl = process.env.MAKER_AUDIO_LLM_BASE_URL?.trim().replace(/\/+$/, '');
  const apiKey = process.env.MAKER_AUDIO_LLM_API_KEY?.trim();
  const model = process.env.MAKER_AUDIO_LLM_MODEL?.trim() || 'gpt-4o-mini';
  return baseUrl && apiKey ? { baseUrl, apiKey, model } : undefined;
}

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

/** Smart acoustic + optional LLM timeline segmentation for ANY audio card. */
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

  // 1. Explicit timeline in prompt
  const fromPrompt = parseSegmentsFromPrompt(options.prompt || '', dur);
  if (fromPrompt.length >= 2) {
    return { segments: fromPrompt, probe, source: '时间脚本' };
  }

  // 2. Build acoustic windows from peaks (12 slices summary)
  const sliceCount = Math.min(12, Math.max(4, Math.round(dur)));
  const sliceSummary: Array<{ start: number; end: number; energy: number }> = [];
  for (let i = 0; i < sliceCount; i++) {
    const pStart = Math.floor((i / sliceCount) * probe.peaks.length);
    const pEnd = Math.max(pStart + 1, Math.floor(((i + 1) / sliceCount) * probe.peaks.length));
    const slice = probe.peaks.slice(pStart, pEnd);
    const avg = slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
    sliceSummary.push({
      start: Number(((i / sliceCount) * dur).toFixed(2)),
      end: Number((((i + 1) / sliceCount) * dur).toFixed(2)),
      energy: Number(avg.toFixed(2)),
    });
  }

  // 3. Try LLM semantic segmentation if configured via environment
  const gw = options.semantic ? resolveSegmentLlmConfig() : undefined;
  if (gw && (options.prompt || options.title || options.srt)) {
    try {
      const promptText = [
        '你是游戏音频设计师。请根据以下音频的时长、能量曲线、标题/描述/字幕，把这段音频切分成 2~5 个连续且覆盖全长的时间段，并给每段一个极简中文动作/声学标签（2~8字，如“雷电蓄力”“呐喊释放”“雷霆爆发”“余波消散”）。',
        `标题: ${options.title || '未命名音频'}`,
        `分类: ${options.category || 'sfx'}`,
        `总时长: ${dur.toFixed(2)}s`,
        options.prompt ? `提示词/描述: ${options.prompt.slice(0, 600)}` : '',
        options.srt ? `字幕: ${options.srt.slice(0, 800)}` : '',
        `能量曲线(0~1): ${sliceSummary.map((s) => `${s.start}-${s.end}s:${s.energy}`).join(', ')}`,
        '只返回严格 JSON 数组，不要 Markdown 代码块，格式: [{"start":0,"end":2.5,"label":"雷电蓄力","note":"简短说明"}]',
      ]
        .filter(Boolean)
        .join('\n');
      const res = await fetch(gw.baseUrl + '/v1/chat/completions', {
        method: 'POST',
        redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + gw.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: gw.model,
          messages: [{ role: 'user', content: promptText }],
          temperature: 0.2,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content || '';
        const jsonMatch = content.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as Array<{
            start?: number;
            end?: number;
            label?: string;
            note?: string;
          }>;
          const valid = parsed
            .filter(
              (item) =>
                typeof item.start === 'number' &&
                typeof item.end === 'number' &&
                item.end > item.start &&
                typeof item.label === 'string' &&
                item.label.trim()
            )
            .slice(0, 8)
            .map((item, idx) => ({
              id: randomUUID(),
              start: Number(Math.max(0, item.start!).toFixed(2)),
              end: Number(Math.min(dur, item.end!).toFixed(2)),
              label: item.label!.trim().slice(0, 20),
              color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
              note: typeof item.note === 'string' ? item.note.trim().slice(0, 120) : undefined,
            }));
          if (valid.length >= 2) return { segments: valid, probe, source: '语义分析' };
        }
      }
    } catch {
      // Fall through to SRT or acoustic fallback
    }
  }

  // 4. SRT fallback
  const fromSrt = parseSegmentsFromSrt(options.srt || '');
  if (fromSrt.length >= 1) return { segments: fromSrt, probe, source: '字幕' };

  // 5. Pure acoustic peak-energy phase segmentation fallback
  if (!probe.peaks.length) return { segments: [], probe };
  if (dur <= 0.5)
    return {
      segments: [{ id: randomUUID(), start: 0, end: dur, label: '全段', color: SEGMENT_COLORS[0] }],
      probe,
    };
  let maxIdx = 0;
  for (let i = 1; i < probe.peaks.length; i++) {
    if (probe.peaks[i] > probe.peaks[maxIdx]) maxIdx = i;
  }
  const peakTime = (maxIdx / Math.max(1, probe.peaks.length)) * dur;
  const segs: CanvasAudioSegment[] = [];
  if (dur <= 2.5) {
    const mid = Number(Math.max(0.25, Math.min(dur - 0.25, peakTime || dur * 0.4)).toFixed(2));
    segs.push(
      { id: randomUUID(), start: 0, end: mid, label: '起音/触发', color: SEGMENT_COLORS[0] },
      { id: randomUUID(), start: mid, end: dur, label: '后段', color: SEGMENT_COLORS[2] }
    );
  } else {
    const t1 = Number(Math.max(0.4, Math.min(dur * 0.35, peakTime * 0.7)).toFixed(2));
    const t2 = Number(Math.max(t1 + 0.5, Math.min(dur * 0.75, peakTime + dur * 0.18)).toFixed(2));
    segs.push(
      { id: randomUUID(), start: 0, end: t1, label: '起音', color: SEGMENT_COLORS[0] },
      { id: randomUUID(), start: t1, end: t2, label: '强音段', color: SEGMENT_COLORS[2] },
      { id: randomUUID(), start: t2, end: dur, label: '尾音', color: SEGMENT_COLORS[3] }
    );
  }
  return { segments: segs, probe, source: '本地能量分析' };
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

async function fetchBuffer(url: string, timeoutMs = 120_000): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new ConsoleError(`下载音频产物失败 (${res.status})。`, 502);
  return Buffer.from(await res.arrayBuffer());
}

async function fetchText(url: string, timeoutMs = 30_000): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) return '';
  return res.text();
}

function arkRequestError(
  body: { error?: { code?: string; message?: string } },
  status: number,
  fallback: string,
  apiKey: string
) {
  const code = body?.error?.code ? '[' + body.error.code + '] ' : '';
  const message = code + (body?.error?.message || fallback + ' (' + status + ')');
  return new ConsoleError(
    message.split(apiKey).join('[已隐藏]'),
    status >= 400 && status < 500 ? 400 : 502
  );
}

/** Upload local file to Ark Files API (`purpose=voice` or `purpose=video`). */
export async function uploadArkFile(
  filePath: string,
  purpose: 'voice' | 'user_data',
  mimeType: string,
  connection = resolveAudioConnection()
): Promise<{ fileId: string; status: string }> {
  const { baseUrl, apiKey } = connection;
  const bytes = fs.readFileSync(filePath);
  const form = new FormData();
  form.append('purpose', purpose);
  form.append('file', new Blob([bytes], { type: mimeType }), path.basename(filePath));
  const res = await fetch(baseUrl + '/files', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + apiKey },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    error?: { message?: string };
  };
  if (!res.ok || !body.id) {
    throw arkRequestError(body, res.status, '上传方舟文件失败', apiKey);
  }
  const fileId = body.id;
  let status = body.status || 'processing';
  const deadline = Date.now() + 90_000;
  while (status !== 'active' && status !== 'failed' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const poll = await fetch(baseUrl + '/files/' + encodeURIComponent(fileId), {
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + apiKey },
      signal: AbortSignal.timeout(15_000),
    });
    const polled = (await poll.json().catch(() => ({}))) as {
      status?: string;
      error?: { message?: string };
    };
    if (!poll.ok) throw arkRequestError(polled, poll.status, '查询方舟文件状态失败', apiKey);
    if (polled.status) status = polled.status;
  }
  if (status !== 'active') {
    throw new ConsoleError(
      '方舟文件处理未就绪 (' + String(status).split(apiKey).join('[已隐藏]') + ')。',
      502
    );
  }
  return { fileId, status };
}

export async function deleteArkFile(fileId: string): Promise<{ deleted: boolean }> {
  const { baseUrl, apiKey } = resolveAudioConnection();
  const res = await fetch(baseUrl + '/files/' + encodeURIComponent(fileId), {
    method: 'DELETE',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + apiKey },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw arkRequestError(body, res.status, '回收音色槽位失败', apiKey);
  }
  return { deleted: true };
}

interface ArkAudioGenResponse {
  id?: string;
  model?: string;
  content?: {
    audios?: Array<{ url?: string; description?: string; type?: string }>;
    video_url?: string;
    video?: { url?: string };
    subtitles?: Array<{ format?: string; url?: string }>;
    subtitles_source?: Array<{ format?: string; url?: string }>;
  };
  usage?: { duration_ms?: number; final_duration_ms?: number };
  error?: { code?: string; message?: string };
}

async function callSeedAudio15(
  payload: Record<string, unknown>,
  connection: ArkConnection
): Promise<ArkAudioGenResponse> {
  const { baseUrl, apiKey } = connection;
  const res = await fetch(baseUrl + '/contents/generations', {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: SEED_AUDIO_MODEL,
      output_format: 'mp3',
      audio_config: { sample_rate: 44100 },
      ...payload,
    }),
    signal: AbortSignal.timeout(600_000),
  });
  const body = (await res.json().catch(() => ({}))) as ArkAudioGenResponse;
  if (!res.ok) {
    throw arkRequestError(body, res.status, 'Seed Audio 1.5 请求失败', apiKey);
  }
  return body;
}

export class CanvasAudioService {
  constructor(private readonly files: MakerCanvasFiles) {}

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
      videoAssetPath?: string;
      targetLanguage?: string;
      glossaries?: Array<{ source: string; target: string }>;
      includeSubtitles?: boolean;
      category?: string;
    }
  ) {
    const connection = resolveAudioConnection();
    const content: Array<Record<string, unknown>> = [];

    if (input.mode === 'dubbing') {
      if (!input.videoAssetPath) throw new ConsoleError('视频翻配需要连接一张视频卡。', 400);
      const vidMedia = await this.files.loadMedia(input.videoAssetPath);
      const uploaded = await uploadArkFile(vidMedia.file, 'user_data', vidMedia.type, connection);
      content.push({
        type: 'video_url',
        role: 'dubbing_video',
        video_url: { url: 'file://' + uploaded.fileId },
      });
      const resp = await callSeedAudio15(
        {
          content,
          include: ['video_url'],
          dubbing_config: {
            target_language: input.targetLanguage || 'en',
            dialogue_enhancement: 'medium',
            ...(input.glossaries?.length ? { glossaries: input.glossaries } : {}),
          },
        },
        connection
      );
      return this.materializeSeedAudioResult(canvasId, resp, 'dubbing', input.prompt || '');
    }

    if (input.mode === 'tav2a') {
      if (!input.videoAssetPath) throw new ConsoleError('视频配声需要连接一张视频卡。', 400);
      const vidMedia = await this.files.loadMedia(input.videoAssetPath);
      const uploaded = await uploadArkFile(vidMedia.file, 'user_data', vidMedia.type, connection);
      content.push({
        type: 'video_url',
        role: 'reference_video',
        video_url: { url: 'file://' + uploaded.fileId },
      });
    }

    if (input.mode === 'ti2a') {
      if (!input.imageAssetPath) throw new ConsoleError('看图生音需要连接一张图片卡。', 400);
      const imgMedia = await this.files.loadMedia(input.imageAssetPath);
      const b64 = fs.readFileSync(imgMedia.file).toString('base64');
      content.push({
        type: 'image_url',
        role: 'reference_image',
        image_url: { url: `data:${imgMedia.type};base64,${b64}` },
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
        const b64 = fs.readFileSync(audMedia.file).toString('base64');
        content.push({
          type: 'audio_url',
          role: 'reference_audio',
          audio_url: { url: `data:${audMedia.type};base64,${b64}` },
        });
      }
    }

    if (input.prompt?.trim()) {
      content.push({ type: 'text', text: input.prompt.trim() });
    }
    if (!content.length) throw new ConsoleError('请填写提示词或连接参考素材。', 400);

    const include: string[] = [];
    if (input.mode === 'tav2a') include.push('video_url');

    const resp = await callSeedAudio15(
      {
        content,
        ...(include.length ? { include } : {}),
      },
      connection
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
      throw new ConsoleError('方舟已返回生成结果，本地下载或导入未完成。请核对原产物。', 502);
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
    const audioBytes = await fetchBuffer(audioUrl);
    const savedAudio = await this.files.importAudio(canvasId, audioBytes, 'audio/mpeg');
    const audioMedia = this.files.readMedia(savedAudio.relativePath);
    const probe = await probeAudioFile(audioMedia.file);

    let videoRelativePath: string | undefined;
    const remoteVideoUrl = resp.content?.video_url || resp.content?.video?.url;
    if (remoteVideoUrl) {
      const vidBytes = await fetchBuffer(remoteVideoUrl, 300_000);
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
    const media = await this.files.loadMedia(input.assetPath);
    const b64 = fs.readFileSync(media.file).toString('base64');
    const content: Array<Record<string, unknown>> = [
      {
        type: 'audio_url',
        role: 'separate_audio',
        audio_url: { url: `data:${media.type};base64,${b64}` },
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
    const resp = await callSeedAudio15({ content }, resolveAudioConnection());
    try {
      return await this.importStems(canvasId, resp);
    } catch {
      throw new ConsoleError('方舟已返回分轨结果，本地下载或导入未完成。请核对原产物。', 502);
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
      const bytes = await fetchBuffer(item.url);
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
    return { stems, usage: resp.usage, model: resp.model || SEED_AUDIO_MODEL };
  }

  async registerVoice(assetPath: string) {
    const media = await this.files.loadMedia(assetPath);
    const { fileId, status } = await uploadArkFile(media.file, 'voice', media.type);
    return { fileId, voiceUri: 'file://' + fileId, status };
  }

  async deleteVoice(fileId: string) {
    return deleteArkFile(fileId);
  }

  /** Export audio card(s) to project assets/audio/{category}/ with optional edit/LUFS + sidecar SRT/JSONL/manifest. */
  async exportToProject(input: {
    items: Array<{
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
      });
      exported.push({ title: item.title, ...result });
    }
    const manifestPath = 'assets/audio/audio-manifest.json';
    return { exported, manifestPath };
  }
}
