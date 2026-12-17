import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import archiver from 'archiver';
import { MakerCanvasFiles } from '../files.js';
import { createId } from '../model.js';
import { createCanvasTemplateModel } from '../templates.js';
import {
  exportTemplateArchive,
  readTemplateArchive,
  templateAssetPaths,
} from '../templateArchive.js';
import { imageAtlasRegions } from '../imageAtlasExport.js';
import { snapshotCanvasSource } from '../dependencies.js';
const { PNG } = require('pngjs');

let root: string, source: MakerCanvasFiles, target: MakerCanvasFiles;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-template-archive-'));
  for (const name of ['source', 'target']) fs.mkdirSync(path.join(root, name));
  source = new MakerCanvasFiles(path.join(root, 'source'));
  target = new MakerCanvasFiles(path.join(root, 'target'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

async function fixture() {
  const png = PNG.sync.write({ width: 2, height: 1, data: Buffer.alloc(8, 255) });
  const input = await source.importImage(png);
  const output = await source.importImage(png);
  const grid = { columns: 2, rows: 1, marginX: 0, marginY: 0, gapX: 0, gapY: 0 };
  const first = {
    id: createId(),
    type: 'image' as const,
    title: '原稿',
    x: 0,
    y: 0,
    width: 240,
    height: 200,
    assetPath: input.relativePath,
    assetVersion: {
      path: input.relativePath,
      version: createHash('sha256').update(png).digest('hex'),
    },
  };
  const second = {
    ...first,
    id: createId(),
    type: 'image-assets' as const,
    title: '资源',
    x: 300,
    assetPath: undefined,
    sourceSnapshot: snapshotCanvasSource(first),
    imageAssetsInfo: {
      width: 2,
      height: 1,
      grid,
      items: imageAtlasRegions(2, 1, grid).map((region, index) => ({
        name: region.name,
        width: region.width,
        height: region.height,
        assetPath: index ? output.relativePath : input.relativePath,
      })),
    },
  };
  const template = await source.saveTemplate({
    id: createId(),
    name: '分享模板',
    workflowOverview: input.relativePath,
    revision: 0,
    skills: ['maker-ui-workflow'],
    nodes: [first, second],
    edges: [{ id: createId(), from: first.id, to: second.id, kind: 'image-assets' }],
  });
  return { template, png };
}

test('ZIP excludes registered samples, auditions and duplicate source paths before reading bytes', async () => {
  const { template } = await fixture();
  delete template.workflowOverview;
  const sample = '.maker/canvases/' + createId() + '/audio/audio-' + createId() + '.mp3';
  const base = {
    id: createId(),
    title: '测试',
    x: 0,
    y: 0,
    width: 360,
    height: 200,
    assetPath: sample,
  };
  template.nodes = [
    {
      ...base,
      type: 'voice',
      voiceInfo: {
        source: 'registered',
        name: '角色',
        voiceUri: 'file://private',
        fileId: 'private',
      },
    },
    {
      ...base,
      id: createId(),
      type: 'audio',
      audioInfo: { duration: 1, category: 'voice', auditionForVoiceId: base.id },
    },
    { ...base, id: createId(), type: 'audio' },
  ];
  template.edges = [];
  const reader = jest.fn(() => {
    throw new Error('must not read private audio');
  });
  const zip = await exportTemplateArchive(template, reader);
  expect(reader).not.toHaveBeenCalled();
  expect(zip.includes(Buffer.from('media/'))).toBe(false);
  const decoded = await readTemplateArchive(zip);
  expect(decoded.assets.size).toBe(0);
  expect(JSON.stringify(decoded.template)).not.toContain('private');
  expect(template.nodes[0].assetPath).toBe(sample);
});

test('ZIP shares assets across projects, preserves skills and allows identical cutouts without overwriting', async () => {
  const { template, png } = await fixture();
  const zip = await source.exportTemplate(template.id, template.revision);
  const decoded = await readTemplateArchive(zip);
  expect(decoded.assets.size).toBe(2);
  expect(new Set(decoded.assets.values()).size).toBe(1);
  const imported = await target.importTemplate(zip);
  expect(imported.id).not.toBe(template.id);
  expect(imported.skills).toEqual(template.skills);
  expect(imported.workflowOverview).toBe(imported.nodes[0].assetPath);
  expect(imported.builtin).toBeUndefined();
  expect(templateAssetPaths(imported)).toHaveLength(2);
  for (const asset of templateAssetPaths(imported)) {
    expect(templateAssetPaths(template)).not.toContain(asset);
    expect(fs.readFileSync(target.readMedia(asset).file)).toEqual(png);
  }
  expect(imported.nodes[1].sourceSnapshot).toEqual(snapshotCanvasSource(imported.nodes[0]));
  expect(imported.nodes[0].assetVersion).toEqual({
    path: imported.nodes[0].assetPath,
    version: createHash('sha256').update(png).digest('hex'),
  });
  const second = await target.importTemplate(zip);
  expect(second.id).not.toBe(imported.id);
  expect(target.getTemplate(imported.id)).toEqual(imported);
  const canvas = await target.create();
  const instance = createCanvasTemplateModel().instantiate(imported, { x: 0, y: 0 });
  await target.save(
    canvas.id,
    { ...canvas, nodes: instance.nodes, edges: instance.edges },
    canvas.revision
  );
  const reopened = await target.load(canvas.id);
  expect(reopened.nodes[0].templateSkills).toEqual(template.skills);
  expect(reopened.nodes[1].assetVersion).toEqual(instance.nodes[1].assetVersion);
});

test('video bytes are imported without creating an extra canvas or retaining task identities', async () => {
  const { template } = await fixture();
  const canvas = await source.create();
  const bytes = Buffer.from('0000ftypisom00000000');
  const video = await source.importVideo(canvas.id, bytes, 'video/mp4');
  template.nodes.push({
    id: createId(),
    type: 'video-source',
    title: '视频',
    x: 600,
    y: 0,
    width: 240,
    height: 200,
    assetPath: video.relativePath,
    generation: { prompt: '动作', taskId: 'remote-secret', attemptId: createId() },
  });
  const saved = await source.saveTemplate(template);
  const imported = await target.importTemplate(
    await source.exportTemplate(saved.id, saved.revision)
  );
  const node = imported.nodes.find((item) => item.type === 'video-source')!;
  expect(node.generation?.taskId).toBeUndefined();
  expect(node.generation?.attemptId).toBeUndefined();
  expect(fs.readFileSync(target.readMedia(node.assetPath!).file)).toEqual(bytes);
  expect(await target.list()).toEqual([]);
});

test('export rejects missing media and stale revision; failed imports remove newly copied media', async () => {
  const { template } = await fixture();
  await expect(source.exportTemplate(template.id, 99)).rejects.toThrow('更新');
  const invalidFile = path.join(root, 'invalid.png');
  fs.writeFileSync(invalidFile, 'not a real image');
  const zip = await exportTemplateArchive(template, (relative) =>
    relative === templateAssetPaths(template)[1]
      ? { file: invalidFile, type: 'image/png' }
      : source.readMedia(relative)
  );
  await expect(target.importTemplate(zip)).rejects.toThrow('PNG');
  expect(fs.readdirSync(path.join(root, 'target/.maker/canvases/images'))).toEqual([]);
  expect((await target.listTemplatePage()).items).toEqual([]);
  fs.unlinkSync(source.readMedia(templateAssetPaths(template)[0]).file);
  await expect(source.exportTemplate(template.id, template.revision)).rejects.toThrow('素材不存在');
});

function pack(entries: Array<[string, Buffer | string]>, symlink = false): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const zip = archiver('zip');
    const chunks: Buffer[] = [];
    zip.on('data', (chunk) => chunks.push(chunk));
    zip.on('error', reject);
    zip.on('end', () => resolve(Buffer.concat(chunks)));
    for (const [name, bytes] of entries) {
      if (symlink) zip.symlink(name, '../../outside');
      else zip.append(bytes, { name });
    }
    void zip.finalize().catch(reject);
  });
}

test('invalid ZIP, missing media, duplicate files, symlinks and corrupt media are rejected', async () => {
  const { template, png } = await fixture();
  const name = 'media/' + createHash('sha256').update(png).digest('hex') + '.png';
  const manifest = JSON.stringify({
    format: 'maker-canvas-template',
    version: 1,
    template,
    assets: Object.fromEntries(templateAssetPaths(template).map((file) => [file, name])),
  });
  const archives = [
    Buffer.from('not zip'),
    await pack([['template.json', manifest]]),
    await pack([
      ['template.json', manifest],
      ['template.json', manifest],
    ]),
    await pack([[name, png]], true),
    await pack([
      ['template.json', manifest],
      [name, 'broken'],
    ]),
    await pack([['unexpected.exe', 'not allowed']]),
  ];
  for (const zip of archives) await expect(target.importTemplate(zip)).rejects.toThrow();
  expect(fs.readdirSync(path.join(root, 'target'))).toEqual([]);
});

test('ZIP strips voice samples and duplicate paths while preserving unrelated stems and remapping sourceAudioId', async () => {
  const canvas = await source.create();
  const mp3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00'), Buffer.alloc(32, 1)]);
  const sample = await source.importAudio(canvas.id, mp3, 'audio/mpeg');
  const stemAudio = await source.importAudio(canvas.id, mp3, 'audio/mpeg');
  const voiceId = createId();
  const mainId = createId();
  const stemId = createId();
  const saved = await source.saveTemplate({
    id: createId(),
    name: '音频母版',
    revision: 0,
    platforms: ['local'],
    nodes: [
      {
        id: voiceId,
        type: 'voice',
        title: '角色音色',
        x: 0,
        y: 0,
        width: 310,
        height: 210,
        assetPath: sample.relativePath,
        voiceInfo: { name: '主角', source: 'sample', voiceUri: '', description: '干声样本' },
      },
      {
        id: mainId,
        type: 'audio',
        title: '双人对手戏',
        x: 380,
        y: 0,
        width: 380,
        height: 240,
        assetPath: sample.relativePath,
        audioInfo: { category: 'scene', duration: 6.5, mode: 'voice' },
      },
      {
        id: stemId,
        type: 'audio',
        title: '轨1 · 人声轨',
        x: 820,
        y: 0,
        width: 340,
        height: 200,
        assetPath: stemAudio.relativePath,
        audioInfo: { category: 'stem', stemType: 'speaker', sourceAudioId: mainId, duration: 6.5 },
      },
    ],
    edges: [
      { id: createId(), from: voiceId, to: mainId, kind: 'voice-ref' },
      { id: createId(), from: mainId, to: stemId, kind: 'audio-stem' },
    ],
  });
  const zip = await source.exportTemplate(saved.id, saved.revision);
  const imported = await target.importTemplate(zip);
  expect(imported.nodes).toHaveLength(3);
  expect(imported.nodes[0].assetPath).toBeUndefined();
  expect(imported.nodes[0].voiceInfo).toBeUndefined();
  expect(imported.nodes[1].assetPath).toBeUndefined();
  expect(fs.readFileSync(target.readMedia(imported.nodes[2].assetPath!).file)).toEqual(mp3);
  const instance = createCanvasTemplateModel().instantiate(imported, { x: 40, y: 40 });
  const instMain = instance.nodes.find((n) => n.title === '双人对手戏')!;
  const instStem = instance.nodes.find((n) => n.title === '轨1 · 人声轨')!;
  expect(instStem.audioInfo?.sourceAudioId).toBe(instMain.id);
  expect(instMain.templatePending).toBeUndefined();
  expect(instStem.templatePending).toBeUndefined();
});
