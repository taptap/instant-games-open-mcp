import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCanvasZip } from '../../canvas/zipArchive.js';
import {
  importParticle,
  listProjectParticles,
  projectParticleBundle,
  unpackParticle,
} from '../particleFiles.js';

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-particles-')));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

async function archive(extra: Record<string, string> = {}) {
  const files = {
    'flash.effect': '<Required material="spark.material"/><TypeDataMesh mesh="Models/Plane.mdl"/>',
    'spark.material': '<surfaceshader name="flame.shader"/><texture name="spark.png"/>',
    'flame.shader': '#include "flame.shaderinc"',
    'flame.shaderinc': '// local',
    'spark.png': 'texture',
    'spark.xml': '<texture/>',
    ...extra,
  };
  const zip = await createCanvasZip(
    Object.entries(files).map(([name, value]) => ({ name, blob: new Blob([value]) }))
  );
  return Buffer.from(await zip.arrayBuffer());
}

test('local project preview resolves rebased material, shader, texture and sidecar without overwriting an existing import', async () => {
  const bundle = await unpackParticle(await archive(), 'flash.effect', 1);
  const result = importParticle(root, 'burst', bundle);
  expect(listProjectParticles(root).effects).toEqual([result.path]);
  const preview = projectParticleBundle(root, result.path);
  expect(preview.files.size).toBe(6);
  expect(preview.files.get(preview.entry)?.toString()).toContain('particle/burst/spark.material');
  expect(preview.files.get(preview.entry)?.toString()).toContain('Models/Plane.mdl');
  expect(preview.files.get('particle/burst/flame.shader')?.toString()).toContain(
    'particle/burst/flame.shaderinc'
  );
  expect(() => importParticle(root, 'burst', bundle)).toThrow(/已存在/);
  expect(fs.readdirSync(path.join(root, 'assets/particle'))).toEqual(['burst']);
});

test('rejects unsupported files, missing entry, duplicate names and invalid paths', async () => {
  await expect(
    unpackParticle(await archive({ 'game.lua': 'script' }), 'flash.effect', 1)
  ).rejects.toThrow();
  await expect(
    unpackParticle(await archive({ 'Flash.effect': 'duplicate' }), 'flash.effect', 1)
  ).rejects.toThrow();
  await expect(unpackParticle(await archive(), 'missing.effect', 1)).rejects.toThrow();
  const bundle = await unpackParticle(await archive(), 'flash.effect', 1);
  expect(() => importParticle(root, '../elsewhere', bundle)).toThrow();
  expect(() => projectParticleBundle(root, 'assets/../flash.effect')).toThrow();
  expect(fs.readdirSync(root)).toEqual([]);
});

test('import respects project read-only paths and symlinks', async () => {
  const bundle = await unpackParticle(await archive(), 'flash.effect', 1);
  fs.writeFileSync(path.join(root, '.gitignore'), 'assets/particle/ignored/');
  expect(() => importParticle(root, 'ignored', bundle)).toThrow(/只读/);
  fs.mkdirSync(path.join(root, 'other'));
  fs.symlinkSync(path.join(root, 'other'), path.join(root, 'assets'), 'junction');
  expect(() => importParticle(root, 'burst', bundle)).toThrow(/符号链接/);
  expect(fs.readdirSync(path.join(root, 'other'))).toEqual([]);
});

test('local references use disk case, tolerate unavailable resources and never follow links', () => {
  const assets = path.join(root, 'assets');
  fs.mkdirSync(path.join(assets, 'Fx'), { recursive: true });
  fs.writeFileSync(path.join(assets, 'Fx', 'Spark.material'), '<texture name="../light.PNG"/>');
  fs.writeFileSync(path.join(assets, 'Light.png'), 'image');
  fs.writeFileSync(path.join(assets, 'Light.xml'), 'sidecar');
  fs.writeFileSync(path.join(root, 'outside.material'), 'outside');
  fs.symlinkSync(root, path.join(assets, 'linked'), 'junction');
  const refs = [
    'fx\\spark.material',
    '/invalid.material',
    '../outside.material',
    'linked/outside.material',
  ];
  fs.writeFileSync(
    path.join(assets, 'test.effect'),
    refs.map((ref) => '<Required material="' + ref + '"/>').join('')
  );
  const { files } = projectParticleBundle(root, 'assets/test.effect');
  expect([...files.keys()]).toEqual(['test.effect', 'Fx/Spark.material', 'Light.png', 'Light.xml']);
  expect(files.get('test.effect')?.toString()).toContain('Fx/Spark.material');
  expect(files.get('Fx/Spark.material')?.toString()).toContain('Light.png');
});

test('a plain file called assets has no project particles', () => {
  fs.writeFileSync(path.join(root, 'assets'), '');
  expect(listProjectParticles(root).effects).toEqual([]);
});

test('XML particle references round-trip once through import and local preview', async () => {
  const zip = await archive({
    'flash.effect': '<Required material="spark&amp;glow.material"/>',
    'spark&glow.material': "<texture name='glow&#x26;it&apos;s&#38;amp;.png'/>",
    "glow&it's&amp;.png": 'texture',
  });
  const result = importParticle(root, 'burst', await unpackParticle(zip, 'flash.effect', 1));
  expect(fs.readFileSync(path.join(root, result.path), 'utf8')).toContain(
    'material="particle/burst/spark&amp;glow.material"'
  );
  const { files } = projectParticleBundle(root, result.path);
  expect(files.get('particle/burst/spark&glow.material')?.toString()).toContain(
    "name='particle/burst/glow&amp;it&apos;s&amp;amp;.png'"
  );
  expect(files.get("particle/burst/glow&it's&amp;.png")?.toString()).toBe('texture');
});
