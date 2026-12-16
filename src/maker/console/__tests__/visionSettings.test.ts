import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  saveVisionSettings,
  readVisionSettings,
  visionSettingsForDisplay,
  deleteVisionSettings,
  validateVisionEndpoint,
  visionChatCompletionsUrl,
  readModelSettings,
  modelSettingsForDisplay,
  updateModelSettings,
} from '../visionSettings.js';
import { configuredUiVisionModels } from '../canvasRecognition.js';
import { startConsoleServer } from '../server.js';
import {
  CanvasAudioService,
  checkCharacterAudioAvailable,
  validateArtifactUrl,
} from '../canvasAudio.js';
import { MakerCanvasFiles } from '../../canvas/files.js';
import { saveProjectConfig, saveTapAuth } from '../../storage.js';
import { ConsoleProjects } from '../projects.js';

let home: string;
let previous: string | undefined;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-vision-settings-'));
  previous = process.env.TAPTAP_MAKER_HOME;
  process.env.TAPTAP_MAKER_HOME = home;
});
afterEach(() => {
  if (previous === undefined) delete process.env.TAPTAP_MAKER_HOME;
  else process.env.TAPTAP_MAKER_HOME = previous;
  fs.rmSync(home, { recursive: true, force: true });
});
const input = {
  endpoint: 'https://example.invalid/v1/chat/completions',
  model: 'gpt-6.1-sol',
  apiKey: 'fixture-private-key',
};

test('updates other models without exposing or dropping saved audio settings', () => {
  const file = path.join(home, 'ui-vision.json');
  const audio = { name: 'Studio', baseUrl: 'https://audio.invalid', apiKey: 'fixture-audio-key' };
  fs.writeFileSync(file, JSON.stringify({ ...readModelSettings(), audio }));
  const display = updateModelSettings({ action: 'select', kind: 'generation', source: 'local' });
  expect(display).not.toHaveProperty('audio');
  expect(JSON.stringify(display)).not.toContain(audio.apiKey);
  expect(JSON.parse(fs.readFileSync(file, 'utf8')).audio).toEqual(audio);
});

test.each(['local', 'chatgpt-web'] as const)(
  'retired %s settings resolve to server without rewriting profiles',
  (source) => {
    saveVisionSettings(input);
    const original = readModelSettings();
    const file = path.join(home, 'ui-vision.json');
    const stored = JSON.stringify({ ...original, vision: { source } });
    fs.writeFileSync(file, stored);
    const result = modelSettingsForDisplay();
    expect(result.vision.source).toBe('server');
    expect(JSON.stringify(result)).not.toContain(input.apiKey);
    expect(readVisionSettings()?.source).toBe('server');
    expect(readModelSettings().profiles).toEqual(original.profiles);
    expect(configuredUiVisionModels()).toMatchObject([{ source: 'server' }]);
    expect(() => updateModelSettings({ action: 'select', kind: 'vision', source })).toThrow(
      '模型来源无效'
    );
    expect(() => saveVisionSettings({ source })).toThrow('旧识图来源已停用');
    expect(fs.readFileSync(file, 'utf8')).toBe(stored);
  }
);

test.each([
  ['https://example.invalid', 'https://example.invalid/chat/completions'],
  ['https://example.invalid/', 'https://example.invalid/chat/completions'],
  ['https://example.invalid/v1/', 'https://example.invalid/v1/chat/completions'],
  ['https://example.invalid/v1/chat/completions', 'https://example.invalid/v1/chat/completions'],
])('normalizes the request URL %s', (base, expected) => {
  expect(validateVisionEndpoint(base)).toBe(expected);
  expect(visionChatCompletionsUrl(base)).toBe(expected);
});

test('settings HTTP route works without a project, requires same origin and redacts the key', async () => {
  const server = await startConsoleServer({
    registry: new ConsoleProjects(path.join(home, 'registry.json')),
    execute: async () => ({ ok: true }),
    html: '',
    version: 'test',
  });
  const url = server.origin + '/api/settings/ui-vision';
  try {
    const read = await fetch(url);
    expect(read.headers.get('cache-control')).toBe('no-store');
    expect(await read.json()).toMatchObject({ configured: false });
    const foreign = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'https://foreign.invalid' },
      body: JSON.stringify(input),
    });
    expect(foreign.status).toBe(403);
    const saved = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: server.origin },
      body: JSON.stringify(input),
    });
    expect(saved.status).toBe(200);
    expect(await saved.text()).not.toContain(input.apiKey);
    const status = await fetch(url);
    expect(await status.json()).toMatchObject({ configured: true, source: 'custom' });
    const modelsUrl = server.origin + '/api/settings/models';
    const models = await fetch(modelsUrl);
    const display = await models.json();
    expect(JSON.stringify(display)).not.toContain(input.apiKey);
    expect(display.generation.source).toBe('maker');
    const denied = await fetch(modelsUrl, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'https://foreign.invalid' },
      body: JSON.stringify({ action: 'select', kind: 'generation', source: 'local' }),
    });
    expect(denied.status).toBe(403);
    const switched = await fetch(modelsUrl, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: server.origin },
      body: JSON.stringify({
        action: 'select',
        kind: 'generation',
        source: 'custom',
        profileId: display.profiles[0].id,
      }),
    });
    expect(switched.status).toBe(200);
    expect((await switched.json()).vision.source).toBe('custom');
    const clear = await fetch(url, { method: 'DELETE', headers: { origin: server.origin } });
    expect(await clear.json()).toMatchObject({ configured: false });
  } finally {
    await server.close();
  }
});

test('settings are private, take effect immediately and never return the key', () => {
  expect(visionSettingsForDisplay().configured).toBe(false);
  const display = saveVisionSettings(input);
  expect(display).toMatchObject({ configured: true, source: 'custom' });
  expect(JSON.stringify(display)).not.toContain(input.apiKey);
  expect(readVisionSettings()?.apiKey).toBe(input.apiKey);
  if (process.platform !== 'win32')
    expect(fs.statSync(path.join(home, 'ui-vision.json')).mode & 0o777).toBe(0o600);
  expect(configuredUiVisionModels()).toMatchObject([{ id: 'gpt-6.1-sol', model: 'gpt-6.1-sol' }]);
  saveVisionSettings({ ...input, apiKey: '' });
  expect(readVisionSettings()?.apiKey).toBe(input.apiKey);
  expect(deleteVisionSettings().configured).toBe(false);
});

test('defaults to server source and can store server source without a second key', () => {
  expect(visionSettingsForDisplay()).toMatchObject({
    source: 'server',
  });
  const display = saveVisionSettings({
    source: 'server',
    endpoint: input.endpoint,
    model: 'another-model',
    apiKey: '',
  });
  expect(display).toMatchObject({ source: 'server', configured: true });
  expect(readVisionSettings()).toMatchObject({
    source: 'server',
  });
});

test('switching away from custom source preserves its private API configuration', () => {
  saveVisionSettings(input);
  saveVisionSettings({ source: 'server', apiKey: '' });
  expect(readVisionSettings()).toMatchObject({
    source: 'server',
    baseUrl: 'https://example.invalid/v1',
    apiKey: input.apiKey,
  });
});

test('changing the base URL cannot silently send an existing key to another service', () => {
  saveVisionSettings(input);
  expect(() =>
    saveVisionSettings({
      ...input,
      endpoint: 'https://other.invalid/v1/chat/completions',
      apiKey: '',
    })
  ).toThrow('重新填写');
  expect(readVisionSettings()?.baseUrl).toBe('https://example.invalid/v1');
});

test.each([
  'https://user:password@example.invalid/v1',
  'https://example.invalid/v1?key=secret',
  'https://example.invalid/v1#secret',
  'http://example.invalid/v1',
  'file:///tmp/key',
])('rejects unsafe endpoint %s', (endpoint) => {
  expect(() => validateVisionEndpoint(endpoint)).toThrow();
});

test('a corrupt settings file can be explicitly replaced using a new key', () => {
  fs.writeFileSync(path.join(home, 'ui-vision.json'), 'invalid JSON');
  expect(() => saveVisionSettings({ ...input, apiKey: '' })).toThrow('无法读取');
  expect(saveVisionSettings(input).configured).toBe(true);
});

test('migrates a legacy API into a shared named profile without changing defaults or exposing keys', () => {
  fs.writeFileSync(path.join(home, 'ui-vision.json'), JSON.stringify(input));
  const display = modelSettingsForDisplay();
  expect(display.vision).toEqual({ source: 'custom', profileId: 'legacy-vision' });
  expect(display.generation).toEqual({ source: 'maker' });
  expect(display.profiles).toMatchObject([
    { name: '识图 API', model: 'gpt-6.1-sol', hasKey: true },
  ]);
  expect(JSON.stringify(display)).not.toContain(input.apiKey);
  updateModelSettings({
    action: 'select',
    kind: 'generation',
    source: 'custom',
    profileId: 'legacy-vision',
  });
  expect(readVisionSettings()?.apiKey).toBe(input.apiKey);
  expect(readModelSettings().generation.profileId).toBe('legacy-vision');
  expect(JSON.parse(fs.readFileSync(path.join(home, 'ui-vision.json'), 'utf8')).version).toBe(2);
});

test('profiles can be edited without retyping a key but not sent silently to another URL', () => {
  const profile = {
    action: 'save-profile',
    name: 'GPT',
    baseUrl: 'https://example.invalid/v1',
    apiKey: input.apiKey,
    model: 'image-model',
  };
  const display = updateModelSettings(profile);
  const id = display.profiles[0].id;
  expect(JSON.stringify(display)).not.toContain(input.apiKey);
  updateModelSettings({ ...profile, id, name: '图片模型', apiKey: '' });
  expect(readModelSettings().profiles[0].apiKey).toBe(input.apiKey);
  expect(() =>
    updateModelSettings({ ...profile, id, baseUrl: 'https://other.invalid', apiKey: '' })
  ).toThrow('重新填写');
  expect(() => updateModelSettings({ ...profile, name: '图片模型' })).toThrow('名称已存在');
  expect(modelSettingsForDisplay().generation.source).toBe('maker');
});

test('selecting and deleting profiles preserves independent choices and rejects dangling references', () => {
  const { profiles } = updateModelSettings({
    action: 'save-profile',
    name: 'GPT',
    baseUrl: 'https://example.invalid',
    apiKey: input.apiKey,
    model: 'gpt-6.1-sol',
  });
  const id = profiles[0].id;
  for (const kind of ['vision', 'generation'])
    updateModelSettings({ action: 'select', kind, source: 'custom', profileId: id });
  expect(() => updateModelSettings({ action: 'delete-profile', id })).toThrow('正在使用');
  updateModelSettings({ action: 'select', kind: 'generation', source: 'local' });
  expect(readVisionSettings()?.source).toBe('custom');
  expect(() =>
    updateModelSettings({
      action: 'select',
      kind: 'generation',
      source: 'custom',
      profileId: 'missing',
    })
  ).toThrow('请选择');
  updateModelSettings({ action: 'select', kind: 'vision', source: 'server' });
  expect(updateModelSettings({ action: 'delete-profile', id }).profiles).toEqual([]);
  expect(readModelSettings().generation).toEqual({ source: 'local' });
});

test('recognition uses the selected custom model instead of the old fixed model', () => {
  const { profiles } = updateModelSettings({
    action: 'save-profile',
    name: '新模型',
    baseUrl: 'https://example.invalid',
    apiKey: input.apiKey,
    model: 'other-model',
  });
  updateModelSettings({
    action: 'select',
    kind: 'vision',
    source: 'custom',
    profileId: profiles[0].id,
  });
  expect(configuredUiVisionModels()).toMatchObject([{ model: 'other-model', source: 'custom' }]);
});

test('standalone audio model settings are disabled while legacy audio entries remain readable on disk', () => {
  const display = modelSettingsForDisplay() as Record<string, unknown>;
  expect(display.audio).toBeUndefined();
  expect(() =>
    updateModelSettings({
      action: 'save-audio',
      name: '工作室',
      baseUrl: 'https://studio.invalid/ark/',
      apiKey: 'audio-fixture',
    })
  ).toThrow('设置操作无效');
  expect(() => updateModelSettings({ action: 'delete-audio' })).toThrow('设置操作无效');

  fs.writeFileSync(
    path.join(home, 'ui-vision.json'),
    JSON.stringify({
      version: 2,
      visionConfigured: true,
      vision: { source: 'server' },
      generation: { source: 'maker' },
      profiles: [],
      audio: {
        name: '旧音频配置',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        apiKey: 'legacy-fixture',
      },
    })
  );
  expect(readModelSettings().generation.source).toBe('maker');
  expect((modelSettingsForDisplay() as Record<string, unknown>).audio).toBeUndefined();
});

test('CanvasAudioService routes dubbing, polling and voice deletion through the Maker audio-v15 gateway', async () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-audio-gw-proj-'));
  const prevServerUrl = process.env.TAPTAP_MAKER_REMOTE_MCP_SERVER_URL;
  const projectId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const macKey = 'mac-secret-fixture-xyz';
  process.env.TAPTAP_MAKER_REMOTE_MCP_SERVER_URL = 'https://fuping.invalid/mcp/v1';
  saveProjectConfig(projectRoot, {
    project_id: projectId,
    user_id: userId,
  });
  saveTapAuth({
    kid: 'kid-fixture',
    mac_key: macKey,
    token_type: 'mac',
    mac_algorithm: 'hmac-sha-1',
  });

  const videoUrl = 'https://app-res.tapimg.com/file/demo.mp4';
  const files = new MakerCanvasFiles(projectRoot);
  const service = new CanvasAudioService(files, { pollIntervalMs: 1, pollTimeoutMs: 5000 });
  const calls: Array<{ url: string; method: string; headers: Headers; body?: unknown }> = [];
  const capabilities = { enabled: true, protocol: 'audio-v15-v1' };
  let supportsHttpsVideo: boolean | undefined;
  const mock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url) === 'https://fuping.invalid/mcp/v1/audio-v15/capabilities') {
      return Response.json({ ...capabilities, supportsHttpsVideo });
    }
    const headers = new Headers(init?.headers);
    calls.push({ url: String(url), method: init?.method || 'GET', headers, body: init?.body });
    if (calls.length === 1) {
      return Response.json(
        { jobId: '33333333-3333-4333-8333-333333333333', status: 'running' },
        { status: 202 }
      );
    }
    if (calls.length === 2) {
      return Response.json({ jobId: '33333333-3333-4333-8333-333333333333', status: 'running' });
    }
    if (calls.length === 3) {
      return Response.json({
        jobId: '33333333-3333-4333-8333-333333333333',
        status: 'failed',
        error: { code: 'UPSTREAM_ERR', message: 'denied ' + macKey },
        requestId: 'req-1',
      });
    }
    return Response.json({ fileId: 'file-gw-1', deleted: true });
  });
  try {
    for (const mode of ['tav2a', 'dubbing'] as const) {
      for (const value of [
        'clip.mp4',
        'file://file-123',
        'data:video/mp4;base64,AAAA',
        'https://127.0.0.1/clip.mp4',
      ]) {
        await expect(service.generate('canvas', { mode, videoUrl: value })).rejects.toThrow(
          '公网 HTTPS'
        );
      }
    }
    expect(mock).not.toHaveBeenCalled();
    await expect(checkCharacterAudioAvailable(projectRoot)).resolves.toBeUndefined();
    for (const mode of ['tav2a', 'dubbing'] as const) {
      for (supportsHttpsVideo of [undefined, false]) {
        await expect(service.generate('canvas', { mode, videoUrl })).rejects.toMatchObject({
          operationNotStarted: true,
          message: expect.stringContaining('暂未开放'),
        });
      }
    }
    mock.mockRejectedValueOnce(new Error('offline'));
    await expect(service.generate('canvas', { mode: 'tav2a', videoUrl })).rejects.toMatchObject({
      operationNotStarted: true,
    });
    expect(calls).toHaveLength(0);
    supportsHttpsVideo = true;
    await expect(service.generate('canvas', { mode: 'dubbing', videoUrl })).rejects.toThrow(
      'denied [已隐藏] [UPSTREAM_ERR] (requestId: req-1)'
    );
    await expect(service.deleteVoice('file-gw-1')).resolves.toEqual({ deleted: true });

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST https://fuping.invalid/mcp/v1/audio-v15/jobs',
      'GET https://fuping.invalid/mcp/v1/audio-v15/jobs/33333333-3333-4333-8333-333333333333',
      'GET https://fuping.invalid/mcp/v1/audio-v15/jobs/33333333-3333-4333-8333-333333333333',
      'DELETE https://fuping.invalid/mcp/v1/audio-v15/files/file-gw-1',
    ]);
    for (const call of calls) {
      expect(call.headers.get('x-taptap-project-id')).toBe(projectId);
      expect(call.headers.get('x-taptap-user-id')).toBe(userId);
      expect(JSON.parse(call.headers.get('x-taptap-mac-token') || '{}')).toEqual({
        kid: 'kid-fixture',
        mac_key: macKey,
      });
    }
    expect(calls[0].headers.get('x-taptap-operation-id')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    const jobPayload = JSON.parse(String(calls[0].body));
    expect(jobPayload.content).toEqual([
      { type: 'video_url', role: 'dubbing_video', video_url: { url: videoUrl } },
    ]);
    expect(jobPayload.model).toBeUndefined();
    expect(jobPayload.dubbing_config).toEqual({
      target_language: 'en',
      dialogue_enhancement: 'medium',
    });

    expect(() =>
      validateArtifactUrl('https://ark-acg-cn-beijing.tos-cn-beijing.volces.com/a.mp3')
    ).not.toThrow();
    expect(() => validateArtifactUrl('https://evilvolces.com/a.mp3')).toThrow('受信任域名');
    expect(() => validateArtifactUrl('http://tos.volces.com/a.mp3')).toThrow('受信任域名');
  } finally {
    mock.mockRestore();
    if (prevServerUrl === undefined) delete process.env.TAPTAP_MAKER_REMOTE_MCP_SERVER_URL;
    else process.env.TAPTAP_MAKER_REMOTE_MCP_SERVER_URL = prevServerUrl;
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});
