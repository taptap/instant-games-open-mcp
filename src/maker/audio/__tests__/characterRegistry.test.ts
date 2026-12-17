import { handleCanvasProjectRoute } from '../../console/canvasRoutes.js';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import {
  updateRegistry,
  readRegistry,
  queryCharacters,
  isFileIdReferenced,
  resolveVoice,
  type CharacterVoiceRecord,
} from '../characterRegistry.js';
import { prepareRemoteProxyToolArgs } from '../../server/proxyAssets.js';
import { MakerCanvasFiles } from '../../canvas/files.js';
let root: string;
const record: CharacterVoiceRecord = {
  id: 'hero',
  name: '莉娅',
  aliases: ['主角'],
  voiceRevision: 1,
  binding: { kind: 'preset', speaker: 'vv' },
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-registry-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
test('persists selected voices only, rejects stale updates and refuses ambiguous aliases', async () => {
  await updateRegistry(root, 0, { id: 'hero', record });
  await expect(updateRegistry(root, 0, { id: 'hero' })).rejects.toThrow('版本冲突');
  expect(queryCharacters(root, '主角').characters[0].name).toBe('莉娅');
  await updateRegistry(root, 1, { id: 'other', record: { ...record, name: '另一位' } });
  expect(queryCharacters(root, '主角').status).toBe('ambiguous');
  expect(queryCharacters(root, 'hero').status).toBe('ready_doubao');
  expect(fs.readdirSync(path.join(root, '.project'))).toEqual(['doubao-voices.json']);
});
test('fails closed on any member of a legacy batch, switched routes and damaged registries', async () => {
  await updateRegistry(root, 0, { id: 'hero', record });
  const send = (toolName: string, args: Record<string, unknown>) =>
    prepareRemoteProxyToolArgs({ targetDir: root, toolName, args });
  expect(() =>
    send('text_to_dialogue', { inputs: [{ character_name: '旁白' }, { character_name: '主角' }] })
  ).toThrow('禁止');
  await updateRegistry(root, 1, { route: 'doubao' });
  for (const tool of [
    'audition_voices_for_character',
    'confirm_character_voice',
    'text_to_dialogue',
  ])
    expect(() => send(tool, { character_name: '新人' })).toThrow('禁止');
  fs.writeFileSync(path.join(root, '.project', 'doubao-voices.json'), '{');
  expect(() => send('text_to_dialogue', {})).toThrow('损坏');
});
test('saved character card rejects raw refs and protects an active voice before any cloud request', async () => {
  const files = new MakerCanvasFiles(root);
  const doc = await files.create();
  const nodeId = randomUUID();
  doc.nodes.push({
    id: nodeId,
    type: 'audio',
    title: '台词',
    x: 0,
    y: 0,
    height: 200,
    width: 300,
    audioInfo: {
      duration: 0,
      category: 'voice',
      characterId: 'hero',
      voiceRevision: 1,
      prompt: '你好',
    },
  });
  await files.save(doc.id, doc, doc.revision);
  fs.mkdirSync(path.join(root, '.maker-mcp'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.maker-mcp', 'config.json'),
    JSON.stringify({ project_id: 'project' })
  );
  const { env } = queryCharacters(root);
  await updateRegistry(root, 0, {
    id: 'hero',
    record: {
      ...record,
      binding: { kind: 'registered', fileId: 'file-a', env, projectId: 'project' },
    },
  });
  async function call(action: string, body: object) {
    const response = { statusCode: 0, setHeader: jest.fn(), writeHead: jest.fn(), end: jest.fn() };
    const request = Readable.from([Buffer.from(JSON.stringify(body))]);
    try {
      await handleCanvasProjectRoute({
        suffix: 'canvases/' + doc.id + '/audio/' + action,
        method: 'POST',
        key: 'project',
        registry: { resolve: () => ({ path: root }) },
        request,
        response,
        searchParams: new URLSearchParams(),
      } as unknown as Parameters<typeof handleCanvasProjectRoute>[0]);
    } catch (error) {
      return (error as Error).message;
    }
    return JSON.stringify(response.end.mock.calls);
  }
  expect(
    await call('generate', {
      nodeId,
      prompt: '你好',
      mode: 'voice',
      previousId: null,
      characterId: 'hero',
      voiceRevision: 1,
      voiceRefs: [{ uri: 'file://bad' }],
    })
  ).toContain('来源');
  expect(await call('delete-voice', { fileId: 'file-a' })).toContain('仍被角色引用');
});

test('protects referenced files in the same environment and project', () => {
  const data = readRegistry(root);
  const context = { projectId: 'project', env: 'rnd' as const };
  data.characters.hero = {
    ...record,
    binding: { kind: 'registered', fileId: 'file-a', ...context },
  };
  expect(isFileIdReferenced(data, context, 'file-a')).toBe(true);
  expect(isFileIdReferenced(data, { ...context, env: 'production' }, 'file-a')).toBe(false);
  expect(() => resolveVoice(data.characters.hero, { ...context, projectId: 'other' })).toThrow(
    '不匹配'
  );
});
test('unconfirmed job cannot be overwritten even with previousId and ready results have separate ids', async () => {
  const files = new MakerCanvasFiles(root);
  const canvas = randomUUID();
  const node = randomUUID();
  const run = jest.fn(async () => ({ requestId: 'remote' }));
  await expect(
    files.recordAudioRequest(canvas, node, 'generate', null, async (progress) => {
      progress({ operationId: 'op' });
      throw new Error('unknown');
    })
  ).rejects.toThrow('unknown');
  const pending = files.readAudioReceipt(canvas, node, 'generate')!;
  expect(pending.operationId).toBe('op');
  await expect(files.recordAudioRequest(canvas, node, 'generate', pending.id, run)).rejects.toThrow(
    '尚未确认'
  );
  expect(run).not.toHaveBeenCalled();
  const result = await files.recordAudioRequest(canvas, randomUUID(), 'generate', null, run);
  expect(result.receiptId).not.toBe('remote');
  expect(result).toMatchObject({ requestId: 'remote' });
});
