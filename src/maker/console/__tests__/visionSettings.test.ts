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
  resolveAudioConnection,
  checkAudioConnection,
  SEED_AUDIO_MODEL,
  modelSettingsForDisplay,
  updateModelSettings,
} from '../visionSettings.js';
import { configuredUiVisionModels } from '../canvasRecognition.js';
import { startConsoleServer } from '../server.js';
import { CanvasAudioService } from '../canvasAudio.js';
import { MakerCanvasFiles } from '../../canvas/files.js';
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
    expect(display).not.toHaveProperty('audio');
    for (const action of ['save-audio', 'delete-audio']) {
      const response = await fetch(modelsUrl, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: server.origin },
        body: JSON.stringify({ action }),
      });
      expect(response.status).toBe(403);
    }
    const check = await fetch(modelsUrl + '/audio/check', {
      method: 'POST',
      headers: { origin: server.origin },
    });
    expect(check.status).toBe(403);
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

test('audio settings preserve image profiles and bind saved keys to the chosen address', () => {
  const env = process.env.ARK_AUDIO_API_KEY;
  process.env.ARK_AUDIO_API_KEY = 'environment-fixture';
  try {
    const official = modelSettingsForDisplay().audio;
    expect(official.source).toBe('environment');
    const input = {
      action: 'save-audio',
      name: '工作室',
      baseUrl: 'https://studio.invalid/ark/',
      apiKey: 'audio-fixture',
    };
    expect(() => updateModelSettings({ ...input, apiKey: '' })).toThrow('API Key');
    fs.writeFileSync(
      path.join(home, 'ui-vision.json'),
      JSON.stringify({
        source: 'custom',
        apiKey: 'image-fixture',
        baseUrl: 'https://image.invalid/v1',
      })
    );
    const saved = updateModelSettings(input);
    for (const suffix of ['?', '#']) {
      expect(
        updateModelSettings({ ...input, baseUrl: input.baseUrl + suffix, apiKey: '' }).audio
      ).toEqual(saved.audio);
    }
    expect(saved.audio).toEqual({
      source: 'saved',
      name: '工作室',
      baseUrl: 'https://studio.invalid/ark',
    });
    expect(JSON.stringify(saved)).not.toContain('fixture');
    expect(readVisionSettings()?.apiKey).toBe('image-fixture');
    saveVisionSettings({ source: 'server' });
    updateModelSettings({ action: 'select', kind: 'generation', source: 'local' });
    updateModelSettings({ ...input, name: '录音室', apiKey: '' });
    expect(resolveAudioConnection()).toEqual({
      baseUrl: saved.audio.baseUrl,
      apiKey: input.apiKey,
    });
    for (const baseUrl of ['https://other.invalid/ark', 'https://studio.invalid/new'])
      expect(() => updateModelSettings({ ...input, baseUrl, apiKey: '' })).toThrow('重新填写');
    expect(() =>
      updateModelSettings({ ...input, baseUrl: 'https://studio.invalid?key=x' })
    ).toThrow('Base URL');
    expect(updateModelSettings({ action: 'delete-audio' }).audio).toEqual(official);
    expect(resolveAudioConnection()).toEqual({
      baseUrl: official.baseUrl,
      apiKey: 'environment-fixture',
    });
    expect(readModelSettings().generation.source).toBe('local');
  } finally {
    if (env === undefined) delete process.env.ARK_AUDIO_API_KEY;
    else process.env.ARK_AUDIO_API_KEY = env;
  }
});

test('audio connection checks the draft or saved credentials without changing settings', async () => {
  const baseUrl = 'https://ark.invalid/api/v3';
  updateModelSettings({ action: 'save-audio', baseUrl, name: 'Studio', apiKey: 'saved-fixture' });
  const original = readModelSettings();
  const request = jest.spyOn(globalThis, 'fetch');
  try {
    await expect(checkAudioConnection({ baseUrl: baseUrl + '/other' })).rejects.toThrow('重新填写');
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValueOnce(Response.json({ data: [{ id: SEED_AUDIO_MODEL }] }));
    await expect(checkAudioConnection({ baseUrl })).resolves.toEqual({ modelVisible: true });
    expect(request).toHaveBeenLastCalledWith(
      baseUrl + '/models',
      expect.objectContaining({
        headers: { Authorization: 'Bearer saved-fixture' },
        redirect: 'error',
      })
    );
    request.mockResolvedValueOnce(Response.json({ data: [{ id: 'other' }] }));
    await expect(
      checkAudioConnection({ baseUrl: baseUrl + '/draft', apiKey: 'draft-fixture' })
    ).resolves.toEqual({ modelVisible: false });
    expect(request).toHaveBeenLastCalledWith(
      baseUrl + '/draft/models',
      expect.objectContaining({
        headers: { Authorization: 'Bearer draft-fixture' },
        redirect: 'error',
      })
    );
    expect(readModelSettings()).toEqual(original);
  } finally {
    request.mockRestore();
  }
});

test.each([
  [401, '鉴权失败'],
  [403, '访问被拒绝'],
  [404, '找不到模型目录'],
  [429, '限流'],
  [200, '有效的模型目录'],
] as const)(
  'audio probe diagnoses HTTP %s without disclosing the upstream body',
  async (status, message) => {
    const request = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ error: 'private-fixture' }, { status }));
    try {
      const check = checkAudioConnection({
        baseUrl: 'https://ark.invalid',
        apiKey: 'private-fixture',
      });
      await expect(check).rejects.toThrow(message);
      await expect(check).rejects.not.toThrow('private-fixture');
    } finally {
      request.mockRestore();
    }
  }
);

test('dubbing pins its Ark credentials through upload, polling and generation, and masks reflected keys', async () => {
  const first = {
    action: 'save-audio',
    name: 'A',
    baseUrl: 'https://a.invalid/api/v3',
    apiKey: 'audio-fixture-A',
  };
  const second = {
    ...first,
    name: 'B',
    baseUrl: 'https://b.invalid/api/v3',
    apiKey: 'audio-fixture-B',
  };
  updateModelSettings(first);
  const file = path.join(home, 'clip.mp4');
  fs.writeFileSync(file, 'fixture');
  const files = new MakerCanvasFiles(home);
  jest.spyOn(files, 'loadMedia').mockResolvedValue({ file, type: 'video/mp4' });
  const service = new CanvasAudioService(files);
  const calls: string[] = [];
  const mock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    calls.push(String(url));
    const active = calls.length > 3 ? second : first;
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + active.apiKey);
    if (calls.length === 1) {
      updateModelSettings(second);
      return Response.json({ id: 'file-fixture', status: 'processing' });
    }
    if (calls.length === 2) return Response.json({ status: 'active' });
    return Response.json(
      { error: { code: 'Denied', message: 'invalid ' + active.apiKey } },
      { status: 403 }
    );
  });
  try {
    await expect(
      service.generate('canvas', { mode: 'dubbing', videoAssetPath: 'clip.mp4' })
    ).rejects.toThrow('[Denied] invalid [已隐藏]');
    await expect(service.deleteVoice('file-fixture')).rejects.toThrow('[Denied] invalid [已隐藏]');
    expect(calls).toEqual([
      first.baseUrl + '/files',
      first.baseUrl + '/files/file-fixture',
      first.baseUrl + '/contents/generations',
      second.baseUrl + '/files/file-fixture',
    ]);
  } finally {
    mock.mockRestore();
  }
});
