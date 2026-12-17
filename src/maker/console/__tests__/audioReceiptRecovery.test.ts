import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MakerCanvasFiles, type AudioReceipt } from '../../canvas/files.js';
import { updateRegistry, voiceContext } from '../../audio/characterRegistry.js';
import { setMakerEnvironmentOverride } from '../../config.js';
import { saveProjectConfig, saveTapAuth } from '../../storage.js';
import { CanvasAudioService } from '../canvasAudio.js';

let root: string;
let originalHome: string | undefined;
let canvasId: string;
let files: MakerCanvasFiles;
const nodeId = randomUUID();
const jobId = randomUUID();
const projectId = randomUUID();
const clipUrl = 'https://ark.volces.com/recovered.mp3';
const clip = fs.readFileSync(
  path.resolve(
    'resources/maker-demo/0b96df640a5d7a3837df8b9e9dc864580fd6c1f05201588778494a881460f326.mp3'
  )
);

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-recovery-'));
  originalHome = process.env.TAPTAP_MAKER_HOME;
  process.env.TAPTAP_MAKER_HOME = path.join(root, 'home');
  setMakerEnvironmentOverride('rnd');
  saveProjectConfig(root, { project_id: projectId, user_id: randomUUID() });
  saveTapAuth({
    kid: 'fixture',
    mac_key: 'fixture',
    token_type: 'mac',
    mac_algorithm: 'hmac-sha-1',
  });
  files = new MakerCanvasFiles(root);
  canvasId = (await files.create('测试', 'empty')).id;
});
afterEach(() => {
  jest.restoreAllMocks();
  setMakerEnvironmentOverride(undefined);
  if (originalHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
  else process.env.TAPTAP_MAKER_HOME = originalHome;
  fs.rmSync(root, { recursive: true, force: true });
});

async function interrupt(action: string, legacy = false) {
  await expect(
    files.recordAudioRequest(
      canvasId,
      nodeId,
      action,
      null,
      async (progress) => {
        progress({
          operationId: randomUUID(),
          jobId,
          scope: legacy ? undefined : voiceContext(root),
        });
        throw new Error('disconnected');
      },
      { dialogueText: '台词' },
      { mode: 'voice', prompt: '台词' }
    )
  ).rejects.toThrow('disconnected');
}
function reopen(action: string) {
  const reopened = new MakerCanvasFiles(root);
  const service = new CanvasAudioService(reopened);
  return reopened.recoverAudioRequest(canvasId, nodeId, action, (record, id) =>
    service.recoverJob(canvasId, action, record, id)
  );
}

test.each(['generate', 'separate'])(
  'recovers %s by GET after restart and retries an interrupted download',
  async (action) => {
    await interrupt(action, action === 'separate');
    let state = 'running';
    let downloadFails = true;
    const remote = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      expect(init?.method || 'GET').toBe('GET');
      if (String(url) === clipUrl)
        return downloadFails
          ? new Response(null, { status: 503 })
          : new Response(new Uint8Array(clip));
      expect(String(url)).toMatch(new RegExp('/jobs/' + jobId + '$'));
      expect(new Headers(init?.headers).get('x-taptap-project-id')).toBe(projectId);
      return Response.json({
        jobId,
        status: state,
        content: { audios: [{ url: clipUrl, type: 'speaker' }] },
      });
    });
    expect((await reopen(action))?.status).toBe('unconfirmed');
    state = 'succeeded';
    await expect(reopen(action)).rejects.toThrow();
    expect(files.readAudioReceipt(canvasId, nodeId, action)?.status).toBe('unconfirmed');
    downloadFails = false;
    const record = await reopen(action);
    expect(record?.status).toBe('ready');
    const result = record?.result as {
      relativePath?: string;
      stems?: Array<{ relativePath: string }>;
      receiptId: string;
    };
    expect(result.receiptId).toBe(record?.id);
    const file = result.relativePath ?? result.stems![0].relativePath;
    expect(fs.readFileSync(files.readMedia(file).file)).toEqual(clip);
    if (action === 'generate')
      expect(result).toMatchObject({
        generatedSnapshot: { dialogueText: '台词' },
        draft: { mode: 'voice' },
      });
    const calls = remote.mock.calls.length;
    expect(await reopen(action)).toEqual(record);
    expect(remote).toHaveBeenCalledTimes(calls);
  }
);

test('recovers only the scoped job and distinguishes lookup errors from a terminal failure', async () => {
  await interrupt('generate');
  const remote = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ code: 'JOB_NOT_FOUND' }, { status: 404 }));
  setMakerEnvironmentOverride('production');
  await expect(reopen('generate')).rejects.toThrow('原环境');
  expect(remote).not.toHaveBeenCalled();
  setMakerEnvironmentOverride('rnd');
  await expect(reopen('generate')).rejects.toThrow();
  expect(files.readAudioReceipt(canvasId, nodeId, 'generate')?.status).toBe('unconfirmed');
  remote.mockResolvedValueOnce(
    Response.json({ jobId, status: 'failed', error: { code: 'INTERRUPTED' } })
  );
  await expect(reopen('generate')).rejects.toThrow('核对原任务');
  expect(files.readAudioReceipt(canvasId, nodeId, 'generate')?.status).toBe('unconfirmed');
  remote.mockResolvedValueOnce(
    Response.json({ jobId, status: 'failed', error: { code: 'UPSTREAM_ERR', message: 'failed' } })
  );
  expect(await reopen('generate')).toMatchObject({
    status: 'failed',
    jobId,
    error: 'failed [UPSTREAM_ERR]',
  });
});

test.each(['submit', 'recover'])('keeps raw exceptions out of %s receipts', async (phase) => {
  const failure = { terminalFailure: true, toString: jest.fn(() => 'internal details') };
  if (phase === 'recover') {
    await interrupt('generate');
    const record = await files.recoverAudioRequest(canvasId, nodeId, 'generate', async () => {
      throw failure;
    });
    expect(record).toMatchObject({ status: 'failed', jobId, error: '音频任务失败。' });
  } else {
    await expect(
      files.recordAudioRequest(canvasId, nodeId, 'generate', null, async () => {
        throw failure;
      })
    ).rejects.toBe(failure);
  }
  expect(failure.toString).not.toHaveBeenCalled();
  expect(files.readAudioReceipt(canvasId, nodeId, 'generate')).toMatchObject({
    status: 'failed',
    error: '音频任务失败。',
  });
});

test.each([
  [429, false, 'unconfirmed'],
  [400, undefined, 'unconfirmed'],
  [503, true, 'rejected'],
  [403, true, 'rejected'],
] as const)(
  'preserves HTTP %s operationNotStarted=%s',
  async (status, operationNotStarted, expected) => {
    const remote = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        Response.json({ code: 'FIXTURE', operationNotStarted }, { status })
      );
    await expect(
      files.recordAudioRequest(canvasId, nodeId, 'generate', null, (progress) =>
        new CanvasAudioService(files, { progress }).generate(canvasId, {
          mode: 'timeline',
          prompt: '音效',
        })
      )
    ).rejects.toThrow();
    const current = await reopen('generate');
    expect(current).toMatchObject({ status: expected, operationId: expect.any(String) });
    const retry = jest.fn(async () => ({ relativePath: 'new' }));
    if (expected === 'unconfirmed') {
      await expect(
        files.recordAudioRequest(canvasId, nodeId, 'generate', current!.id, retry)
      ).rejects.toThrow('尚未确认');
      expect(retry).not.toHaveBeenCalled();
    } else
      await expect(
        files.recordAudioRequest(canvasId, nodeId, 'generate', current!.id, retry)
      ).resolves.toHaveProperty('receiptId');
    expect(remote).toHaveBeenCalledTimes(1);
  }
);

test('preserves registration receipts in their originating environment and project', async () => {
  const source = await files.importAudio(canvasId, clip, 'audio/mpeg');
  const remote = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      Response.json({ fileId: 'file-' + voiceContext(root).env, status: 'active' })
    );
  const register = () => {
    const scope = voiceContext(root);
    return files.recordAudioRequest(
      canvasId,
      nodeId,
      'register-voice',
      null,
      () => new CanvasAudioService(files).registerVoice(source.relativePath, scope),
      { assetPath: source.relativePath },
      undefined,
      scope
    );
  };
  await expect(register()).resolves.toMatchObject({ fileId: 'file-rnd', env: 'rnd', projectId });
  setMakerEnvironmentOverride('production');
  expect(files.readAudioReceipt(canvasId, nodeId, 'register-voice')).toBeUndefined();
  await expect(register()).resolves.toMatchObject({
    fileId: 'file-production',
    env: 'production',
    projectId,
  });
  setMakerEnvironmentOverride('rnd');
  expect(files.readAudioReceipt(canvasId, nodeId, 'register-voice')?.result).toMatchObject({
    fileId: 'file-rnd',
  });
  saveProjectConfig(root, { project_id: randomUUID(), user_id: randomUUID() });
  expect(files.readAudioReceipt(canvasId, nodeId, 'register-voice')).toBeUndefined();
  expect(remote).toHaveBeenCalledTimes(2);
});

test('legacy registration needs a corroborating character binding, and an ambiguous upload remains blocked', async () => {
  const folder = path.join(root, '.maker', 'canvases', canvasId, 'audio-requests');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, nodeId + '-register-voice.json');
  const old: AudioReceipt = {
    id: randomUUID(),
    status: 'ready',
    result: { fileId: 'file-legacy' },
  };
  fs.writeFileSync(file, JSON.stringify(old));
  expect(files.readAudioReceipt(canvasId, nodeId, 'register-voice')).toBeUndefined();
  await updateRegistry(root, 0, {
    id: 'hero',
    record: {
      id: 'hero',
      name: '角色',
      aliases: [],
      voiceRevision: 1,
      binding: { kind: 'registered', ...voiceContext(root), fileId: 'file-legacy' },
    },
  });
  expect(files.readAudioReceipt(canvasId, nodeId, 'register-voice')?.result).toMatchObject({
    env: 'rnd',
    projectId,
    fileId: 'file-legacy',
  });
  setMakerEnvironmentOverride('production');
  expect(files.readAudioReceipt(canvasId, nodeId, 'register-voice')).toBeUndefined();
  fs.writeFileSync(file, JSON.stringify({ ...old, status: 'unconfirmed' }));
  const upload = jest.fn();
  await expect(
    files.recordAudioRequest(canvasId, nodeId, 'register-voice', old.id, upload)
  ).rejects.toThrow('尚未确认');
  expect(upload).not.toHaveBeenCalled();
});
