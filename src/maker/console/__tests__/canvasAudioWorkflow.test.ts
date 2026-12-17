import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MakerCanvasFiles } from '../../canvas/files.js';
import { CanvasAudioService, parseSegmentsFromSrt } from '../canvasAudio.js';

let root: string;
let files: MakerCanvasFiles;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-sound-workflow-'));
  files = new MakerCanvasFiles(root);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

test('exports preserve same-name audio, subtitles and previous manifest entries', async () => {
  const dir = path.join(root, 'assets/audio/sfx');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, '命中.srt'), 'user');
  const parts = [
    { ext: '.mp3', bytes: Buffer.from('one') },
    { ext: '.srt', bytes: Buffer.from('new') },
  ];
  const a = await files.exportAudioAsset('sfx', '命中', parts, { title: '命中' });
  const b = await files.exportAudioAsset(
    'sfx',
    '命中',
    [{ ext: '.mp3', bytes: Buffer.from('two') }],
    { title: '命中' }
  );
  expect(a.relativePath).toBe('assets/audio/sfx/命中-2.mp3');
  expect(a.sidecars).toEqual(['assets/audio/sfx/命中-2.srt']);
  expect(b.relativePath).toBe('assets/audio/sfx/命中-3.mp3');
  expect(fs.readFileSync(path.join(dir, '命中.srt'), 'utf8')).toBe('user');
  const manifest = path.join(root, 'assets/audio/audio-manifest.json');
  expect(
    JSON.parse(fs.readFileSync(manifest, 'utf8')).items.map((x: { file: string }) => x.file)
  ).toEqual([a.relativePath, b.relativePath]);
  fs.writeFileSync(manifest, 'broken');
  await expect(files.exportAudioAsset('sfx', 'other', parts, {})).rejects.toThrow();
  expect(fs.existsSync(path.join(dir, 'other.mp3'))).toBe(false);
  expect(fs.readFileSync(manifest, 'utf8')).toBe('broken');
});

test('a paid response can be recovered by its original card and stale submissions cannot charge again', async () => {
  const canvas = randomUUID(),
    node = randomUUID();
  const result = { relativePath: 'local-clip' };
  let finish!: (value: typeof result) => void;
  const pending = new Promise<typeof result>((resolve) => {
    finish = resolve;
  });
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const run = jest.fn(() => {
    started();
    return pending;
  });
  const submitted = files.recordAudioRequest(canvas, node, 'generate', null, run);
  await ready;
  try {
    await expect(files.recordAudioRequest(canvas, node, 'generate', null, run)).rejects.toThrow(
      '仍在执行'
    );
  } finally {
    finish(result);
    await submitted;
  }
  const reopened = new MakerCanvasFiles(root);
  expect(reopened.readAudioReceipt(canvas, node, 'generate')).toMatchObject({
    status: 'ready',
    result,
  });
  expect(reopened.readAudioReceipt(canvas, randomUUID(), 'generate')).toBeUndefined();
  await expect(reopened.recordAudioRequest(canvas, node, 'generate', null, run)).rejects.toThrow(
    '原结果'
  );
  expect(run).toHaveBeenCalledTimes(1);
  await expect(
    files.recordAudioRequest(canvas, node, 'separate', null, async () => {
      throw new Error('connection lost');
    })
  ).rejects.toThrow();
  expect(reopened.readAudioReceipt(canvas, node, 'separate')?.status).toBe('unconfirmed');
});

test('missing FFmpeg tools keep the original import and explain edits and transcoding', async () => {
  const canvas = await files.create('离线音效', 'empty');
  const bytes = Buffer.alloc(46);
  bytes.write('RIFF');
  bytes.writeUInt32LE(38, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(16000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(2, 40);
  // Look for the executables in an empty directory, independently of the CI host's PATH.
  const native = jest.requireActual<typeof import('node:child_process')>('node:child_process');
  jest.doMock('node:child_process', () => ({
    ...native,
    execFile: (tool: string, args: string[], options: object, callback: () => void) =>
      native.execFile(path.join(root, tool), args, options, callback),
  }));
  try {
    let service!: CanvasAudioService;
    jest.isolateModules(() => {
      const isolated = jest.requireActual<typeof import('../canvasAudio.js')>('../canvasAudio.js');
      service = new isolated.CanvasAudioService(files);
    });
    const imported = await service.importAudioBytes(canvas.id, bytes, 'audio/wav');
    expect(imported.probeWarning).toMatch(/ffprobe.*ffmpeg.*PATH/);
    expect(imported.peaks).toEqual([]);
    const item = { title: '原音', assetPath: imported.relativePath };
    const original = await service.exportToProject({ items: [item] });
    expect(fs.readFileSync(path.join(root, original.exported[0].relativePath))).toEqual(bytes);
    const edited = { ...item, edit: { gainDb: 3 } };
    for (const run of [
      () => service.applyEdit(canvas.id, edited),
      () => service.exportToProject({ items: [edited] }),
    ]) {
      await expect(run()).rejects.toMatchObject({
        status: 503,
        message: expect.stringMatching(/找不到 ffmpeg.*PATH/),
      });
    }
  } finally {
    jest.dontMock('node:child_process');
  }
});

const mediaTest = ['ffmpeg', 'ffprobe'].every((cmd) => spawnSync(cmd, ['-version']).status === 0)
  ? test
  : test.skip;
mediaTest('M4A exports as a playable MP3 and unedited WAV keeps its original bytes', async () => {
  const service = new CanvasAudioService(files);
  const canvas = await files.create('游戏命中音效', 'empty');
  for (const format of ['m4a', 'wav']) {
    const fixture = path.join(root, '命中.' + format);
    expect(
      spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=0.4', fixture]).status
    ).toBe(0);
    const original = fs.readFileSync(fixture);
    const imported = await files.importAudio(
      canvas.id,
      original,
      format === 'm4a' ? 'audio/mp4' : 'audio/wav'
    );
    const result = await service.exportToProject({
      items: [{ title: format, assetPath: imported.relativePath }],
    });
    const expectedExt = format === 'm4a' ? 'mp3' : 'wav';
    const output = result.exported[0].relativePath;
    expect(output).toBe('assets/audio/sfx/' + format + '.' + expectedExt);
    const file = path.join(root, output);
    if (format === 'wav') expect(fs.readFileSync(file)).toEqual(original);
    else {
      const codec = spawnSync(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', file],
        { encoding: 'utf8' }
      );
      expect(codec.stdout.trim()).toBe('mp3');
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(root, result.manifestPath), 'utf8'));
    expect(manifest.items.at(-1).file).toBe(output);
  }
});

mediaTest(
  'local import stays offline, and trimmed audio, captions and words share the new clock',
  async () => {
    const wav = path.join(root, 'fixture.wav');
    expect(
      spawnSync('ffmpeg', [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=6',
        wav,
      ]).status
    ).toBe(0);
    const canvas = await files.create('test', 'empty');
    const service = new CanvasAudioService(files);
    const request = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('unexpected network request'));
    const originalUrl = process.env.MAKER_AUDIO_LLM_BASE_URL;
    const originalKey = process.env.MAKER_AUDIO_LLM_API_KEY;
    try {
      process.env.MAKER_AUDIO_LLM_BASE_URL = 'https://fixture.invalid';
      process.env.MAKER_AUDIO_LLM_API_KEY = 'fixture';
      const imported = await service.importAudioBytes(canvas.id, fs.readFileSync(wav), 'audio/wav');
      expect(imported.segments).toEqual([]);
      const analyzed = await service.analyzeSegments({
        assetPath: imported.relativePath,
        title: 'private filename',
        prompt: '[0-2s] 蓄力 [2-4s] 爆发',
        semantic: true,
      });
      expect(analyzed.segments).toEqual([]);
      const fromSrt = await service.analyzeSegments({
        assetPath: imported.relativePath,
        srt: '1\n00:00:01,000 --> 00:00:03,000\n真实字幕',
      });
      expect(fromSrt.segments).toMatchObject([{ start: 1, end: 3, label: '真实字幕' }]);
      expect(request).not.toHaveBeenCalled();
      const input = {
        assetPath: imported.relativePath,
        title: '音效',
        category: 'sfx',
        edit: { trimStart: 3, trimEnd: 5, speed: 2 },
        segments: [{ id: randomUUID(), start: 2, end: 4, label: '命中' }],
        srt: '1\n00:00:02,000 --> 00:00:04,000\n命中\n\n2\n00:00:05,000 --> 00:00:06,000\n尾音',
        words: [{ char: '响', start: 3.2, end: 3.6 }],
      };
      const clip = await service.applyEdit(canvas.id, { ...input, sourceSrt: input.srt });
      expect(clip.duration).toBeCloseTo(1, 0);
      expect(clip.segments[0]).toMatchObject({ start: 0, end: 0.5, label: '命中' });
      expect(clip.words).toEqual([{ char: '响', start: 0.1, end: 0.3 }]);
      expect(clip.sourceSrt).toBe(clip.srt);
      expect(parseSegmentsFromSrt(clip.srt || '')).toMatchObject([
        { start: 0, end: 0.5, label: '命中' },
      ]);
      const result = await service.exportToProject({ items: [input] });
      const [srt, words] = result.exported[0].sidecars;
      expect(fs.readFileSync(path.join(root, srt), 'utf8')).toBe(clip.srt);
      expect(JSON.parse(fs.readFileSync(path.join(root, words), 'utf8'))).toEqual(clip.words[0]);
      const manifest = JSON.parse(fs.readFileSync(path.join(root, result.manifestPath), 'utf8'));
      expect(manifest.items[0].segments).toEqual(clip.segments);
    } finally {
      request.mockRestore();
      if (originalUrl === undefined) delete process.env.MAKER_AUDIO_LLM_BASE_URL;
      else process.env.MAKER_AUDIO_LLM_BASE_URL = originalUrl;
      if (originalKey === undefined) delete process.env.MAKER_AUDIO_LLM_API_KEY;
      else process.env.MAKER_AUDIO_LLM_API_KEY = originalKey;
    }
  }
);
