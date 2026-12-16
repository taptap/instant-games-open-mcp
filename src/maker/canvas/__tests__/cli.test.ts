import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCanvasCli } from '../cli.js';
import { canvasConsoleConnection } from '../../console/cli.js';

jest.mock('../../console/cli.js', () => ({ canvasConsoleConnection: jest.fn() }));

test('character lookup never opens a console or registers a session', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-lookup-'));
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    jest.mocked(canvasConsoleConnection).mockClear();
    await runCanvasCli('audio-characters', { target_dir: root, q: '主角', with_lines: true });
    await expect(
      runCanvasCli('audio-characters', { target_dir: root, session_id: 'x' })
    ).rejects.toThrow('--session-id');
    expect(canvasConsoleConnection).not.toHaveBeenCalled();
    expect(fs.readdirSync(root)).toEqual([]);
  } finally {
    print.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('local media replacement forwards targetId and refuses generation inputs before upload', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-media-replace-'));
  const file = path.join(root, 'local.png');
  fs.writeFileSync(
    file,
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
      'base64'
    )
  );
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const request = jest.fn(async () => ({ id: 'operation', status: 'queued' }));
  const transfer = jest.fn(async () =>
    Response.json({ relativePath: '.maker/canvases/images/local.png' })
  );
  jest.mocked(canvasConsoleConnection).mockResolvedValue({ request, transfer } as any);
  const targetId = '33333333-3333-4333-8333-333333333333';
  const options = {
    target_dir: root,
    page_id: '11111111-1111-4111-8111-111111111111',
    canvas_id: '22222222-2222-4222-8222-222222222222',
    revision: '1',
    file,
  };
  try {
    await runCanvasCli('import', { ...options, input: JSON.stringify({ targetId }) });
    expect(request).toHaveBeenCalledWith(
      '/automation/submit',
      expect.objectContaining({
        input: expect.objectContaining({ targetId, assetPath: '.maker/canvases/images/local.png' }),
      })
    );
    transfer.mockClear();
    await expect(
      runCanvasCli('import', {
        ...options,
        input: JSON.stringify({ targetId, prompt: 'generate' }),
      })
    ).rejects.toThrow('targetId');
    expect(transfer).not.toHaveBeenCalled();
  } finally {
    print.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('changed-image retry accepts explicit paid authorization and forwards one card command', async () => {
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const request = jest.fn(async () => ({ id: 'operation', status: 'queued' }));
  jest.mocked(canvasConsoleConnection).mockResolvedValue({ request } as any);
  try {
    await runCanvasCli('retry-changed-image', {
      target_dir: '/tmp',
      page_id: '11111111-1111-4111-8111-111111111111',
      canvas_id: '22222222-2222-4222-8222-222222222222',
      revision: '1',
      input: JSON.stringify({ id: '33333333-3333-4333-8333-333333333333' }),
      allow_paid: true,
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      '/automation/submit',
      expect.objectContaining({
        action: 'retry-changed-image',
        allowPaid: true,
        input: { id: '33333333-3333-4333-8333-333333333333' },
      })
    );
  } finally {
    print.mockRestore();
  }
});

test('template import uses the archive service without a page and returns the new identity', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-template-import-'));
  const filename = path.join(root, 'template.zip');
  const bytes = Buffer.from([80, 75, 3, 4]);
  fs.writeFileSync(filename, bytes);
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const transfer = jest.fn(async () =>
    Response.json({ id: 'new-template', revision: 1, name: 'Room', skills: ['room-workflow'] })
  );
  jest.mocked(canvasConsoleConnection).mockResolvedValue({ transfer } as any);
  try {
    await runCanvasCli('import-template', { target_dir: root, file: filename });
    expect(transfer).toHaveBeenCalledWith('/templates/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: new Uint8Array(bytes),
    });
    expect(JSON.parse(String(print.mock.calls.at(-1)![0]))).toEqual({
      templateId: 'new-template',
      revision: 1,
      name: 'Room',
      skills: ['room-workflow'],
    });
    transfer.mockRejectedValueOnce(new Error('模板包哈希不匹配'));
    await expect(
      runCanvasCli('import-template', { target_dir: root, file: filename })
    ).rejects.toThrow('模板包哈希不匹配');
    expect(transfer).toHaveBeenCalledTimes(2);
    expect(fs.readFileSync(filename)).toEqual(bytes);
  } finally {
    print.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('template import rejects missing or unsupported files before connecting', async () => {
  const connect = jest.mocked(canvasConsoleConnection);
  connect.mockClear();
  for (const file of [undefined, true, 'relative.zip', '/tmp/template.png']) {
    await expect(
      runCanvasCli('import-template', {
        target_dir: '/tmp',
        ...(file !== undefined ? { file } : {}),
      })
    ).rejects.toThrow();
  }
  expect(connect).not.toHaveBeenCalled();
});

test('template export writes a named directory without a page and preserves existing files', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-template-cli-'));
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const transfer = jest.fn(async () => new Response(new Uint8Array([80, 75, 3, 4])));
  const connect = jest.mocked(canvasConsoleConnection);
  connect.mockResolvedValue({ transfer } as any);
  const options = {
    target_dir: root,
    id: '02dad07d-1364-4228-b4bf-7f4149641254',
    revision: '1',
    output_dir: root,
  };
  try {
    fs.writeFileSync(path.join(root, 'template.zip'), 'existing');
    await runCanvasCli('export-template', options);
    const result = JSON.parse(String(print.mock.calls.at(-1)![0]));
    expect(result).toMatchObject({ templateId: options.id, revision: 1, size: 4 });
    expect(result.outputPath).toBe(path.join(fs.realpathSync(root), 'template-1.zip'));
    expect(fs.readFileSync(result.outputPath)).toEqual(Buffer.from([80, 75, 3, 4]));
    expect(fs.readFileSync(path.join(root, 'template.zip'), 'utf8')).toBe('existing');
    expect(transfer).toHaveBeenCalledWith('/templates/' + options.id + '/export?revision=1');
    transfer.mockRejectedValueOnce(new Error('模板已更新，请刷新列表。'));
    await expect(runCanvasCli('export-template', options)).rejects.toThrow('模板已更新');
    expect(fs.readdirSync(root)).toHaveLength(2);
    connect.mockClear();
    await expect(runCanvasCli('export-template', { ...options, revision: '0' })).rejects.toThrow(
      '--revision'
    );
    await expect(runCanvasCli('export-template', { ...options, output_dir: true })).rejects.toThrow(
      '--output-dir'
    );
    expect(connect).not.toHaveBeenCalled();
  } finally {
    print.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('audio generate requires explicit paid authorization before any cloud call', async () => {
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const request = jest.fn(async () => ({ id: 'job', status: 'succeeded' }));
  const connect = jest.mocked(canvasConsoleConnection);
  connect.mockClear();
  connect.mockResolvedValue({ request } as any);
  const options = {
    target_dir: '/tmp',
    canvas_id: '22222222-2222-4222-8222-222222222222',
    input: JSON.stringify({ prompt: '宝物开启音效' }),
  };
  try {
    await expect(runCanvasCli('audio-generate', options)).rejects.toThrow('--allow-paid');
    expect(request).not.toHaveBeenCalled();

    await runCanvasCli('audio-generate', { ...options, allow_paid: true });
    expect(request).toHaveBeenCalledWith(
      '/22222222-2222-4222-8222-222222222222/audio/generate',
      { prompt: '宝物开启音效' },
      18 * 60 * 1000
    );
  } finally {
    print.mockRestore();
  }
});

test('audio presets and voice commands reuse the console audio routes', async () => {
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const request = jest.fn(async () => ({ ok: true }));
  jest.mocked(canvasConsoleConnection).mockResolvedValue({ request } as any);
  const base = {
    target_dir: '/tmp',
    canvas_id: '22222222-2222-4222-8222-222222222222',
  };
  try {
    await runCanvasCli('audio-presets', base);
    expect(request).toHaveBeenLastCalledWith(
      '/22222222-2222-4222-8222-222222222222/audio/preset-voices',
      {},
      120 * 1000
    );

    await runCanvasCli('audio-register-voice', {
      ...base,
      input: JSON.stringify({ assetPath: '.maker/canvases/x/audio/audio-1.mp3' }),
    });
    expect(request).toHaveBeenLastCalledWith(
      '/22222222-2222-4222-8222-222222222222/audio/register-voice',
      { assetPath: '.maker/canvases/x/audio/audio-1.mp3' },
      120 * 1000
    );

    await runCanvasCli('audio-delete-voice', {
      ...base,
      input: JSON.stringify({ fileId: 'file-v-1' }),
    });
    expect(request).toHaveBeenLastCalledWith(
      '/22222222-2222-4222-8222-222222222222/audio/delete-voice',
      { fileId: 'file-v-1' },
      120 * 1000
    );
  } finally {
    print.mockRestore();
  }
});

test('audio import uploads raw bytes and only writes the canvas cache', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-audio-cli-'));
  const file = path.join(root, 'voice.mp3');
  // Minimal MPEG frame header so callers can see a real audio file.
  fs.writeFileSync(file, Buffer.from([0xff, 0xfb, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00]));
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const transfer = jest
    .fn<Promise<Response>, [string, RequestInit]>()
    .mockResolvedValue(
      Response.json({ relativePath: '.maker/canvases/x/audio/audio-1.mp3', duration: 0.1 })
    );
  jest.mocked(canvasConsoleConnection).mockResolvedValue({ transfer } as any);
  try {
    await runCanvasCli('audio-import', {
      target_dir: root,
      canvas_id: '22222222-2222-4222-8222-222222222222',
      file,
    });
    const [, init] = transfer.mock.calls[0];
    expect(transfer.mock.calls[0][0]).toBe('/22222222-2222-4222-8222-222222222222/audio/import');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('audio/mpeg');
    expect(Buffer.from(init.body as Uint8Array).length).toBe(8);
    const result = JSON.parse(String(print.mock.calls.at(-1)![0]));
    expect(result).toMatchObject({
      source: 'canvas-cache',
      relativePath: '.maker/canvases/x/audio/audio-1.mp3',
    });
    expect(result.next).toContain('assets/audio/');

    await expect(
      runCanvasCli('audio-import', {
        target_dir: root,
        canvas_id: '22222222-2222-4222-8222-222222222222',
      })
    ).rejects.toThrow('--file');
  } finally {
    print.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('audio export forwards the manifest request and refuses unknown options', async () => {
  const print = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
  const request = jest.fn(async () => ({
    exported: [],
    manifestPath: 'assets/audio/audio-manifest.json',
  }));
  jest.mocked(canvasConsoleConnection).mockResolvedValue({ request } as any);
  const options = {
    target_dir: '/tmp',
    canvas_id: '22222222-2222-4222-8222-222222222222',
    input: JSON.stringify({
      items: [{ title: '开门声', assetPath: '.maker/canvases/x/audio/a.mp3', category: 'sfx' }],
    }),
  };
  try {
    await runCanvasCli('audio-export', options);
    expect(request).toHaveBeenCalledWith(
      '/22222222-2222-4222-8222-222222222222/audio/export',
      { items: [{ title: '开门声', assetPath: '.maker/canvases/x/audio/a.mp3', category: 'sfx' }] },
      120 * 1000
    );

    await expect(runCanvasCli('audio-export', { ...options, page_id: 'x' })).rejects.toThrow(
      '--page-id'
    );
    await expect(runCanvasCli('audio-export', { ...options, canvas_id: 'bad' })).rejects.toThrow(
      '--canvas-id'
    );
  } finally {
    print.mockRestore();
  }
});
