import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  createProjectFolder,
  deleteProjectAssets,
  getProjectModelPreview,
  listProjectAssets,
  moveProjectAssets,
  readProjectAssetText,
  readProjectModelPreviewFile,
  renameProjectAsset,
  serveProjectAssetFile,
} from '../projectAssets.js';
import { getConsoleHtml } from '../web.js';
import { consoleScript } from '../webScript.js';
import { isWorkbenchPage } from '../workbenchState.js';

// Minimal valid 1x1 PNG
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
);

let root: string;

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-project-assets-')));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(root, '.project'), '{}');
  fs.mkdirSync(path.join(root, 'assets', 'textures'), { recursive: true });
  fs.mkdirSync(path.join(root, 'assets', 'models'), { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets', 'textures', 'hero.png'), TINY_PNG);
  fs.writeFileSync(path.join(root, 'assets', 'textures', 'hero.png.meta'), '{"uuid":"1111"}');
  fs.writeFileSync(path.join(root, 'scripts', 'main.lua'), 'print("hello")\nreturn true\n');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

test('listProjectAssets paginates immediate directory children, excludes .git/symlinks, and tracks paired .meta', () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'maker-outside-'));
  try {
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
    fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'link.txt'));

    const rootList = listProjectAssets(root, new URLSearchParams('dir=&limit=10'));
    const names = rootList.items.map((item) => item.name);
    expect(names).toContain('assets');
    expect(names).toContain('scripts');
    expect(names).not.toContain('.git');
    expect(names).not.toContain('link.txt');

    const texList = listProjectAssets(root, new URLSearchParams('dir=assets/textures'));
    expect(texList.items).toHaveLength(1);
    expect(texList.items[0]).toMatchObject({
      name: 'hero.png',
      kind: 'image',
      hasMeta: true,
      previewable: true,
      width: 1,
      height: 1,
    });

    const texWithMeta = listProjectAssets(
      root,
      new URLSearchParams('dir=assets/textures&showMeta=1')
    );
    expect(texWithMeta.items.map((i) => i.name)).toEqual(['hero.png', 'hero.png.meta']);

    // Pagination check
    for (let i = 0; i < 5; i++) {
      fs.writeFileSync(path.join(root, 'scripts', `file_${i}.lua`), `-- ${i}`);
    }
    const page1 = listProjectAssets(root, new URLSearchParams('dir=scripts&offset=0&limit=3'));
    const page2 = listProjectAssets(root, new URLSearchParams('dir=scripts&offset=3&limit=3'));
    expect(page1.total).toBe(6);
    expect(page1.hasMore).toBe(true);
    expect(page1.items).toHaveLength(3);
    expect(page2.hasMore).toBe(false);
    expect(page2.items).toHaveLength(3);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('readProjectAssetText truncates large files and flags binary files', () => {
  const normal = readProjectAssetText(root, 'scripts/main.lua');
  expect(normal.binary).toBe(false);
  expect(normal.truncated).toBe(false);
  expect(normal.content).toContain('print("hello")');

  fs.writeFileSync(path.join(root, 'scripts', 'huge.txt'), 'a'.repeat(300 * 1024));
  const huge = readProjectAssetText(root, 'scripts/huge.txt');
  expect(huge.truncated).toBe(true);
  expect(huge.previewBytes).toBe(256 * 1024);

  fs.writeFileSync(path.join(root, 'scripts', 'bin.dat'), Buffer.from([1, 2, 0, 3, 4]));
  const bin = readProjectAssetText(root, 'scripts/bin.dat');
  expect(bin.binary).toBe(true);
  expect(bin.content).toBe('');
});

test('serveProjectAssetFile supports Range requests, ETag 304, and rejects path traversal', async () => {
  const mediaBytes = Buffer.from('0123456789abcdef');
  fs.writeFileSync(path.join(root, 'assets', 'clip.mp4'), mediaBytes);

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      await serveProjectAssetFile(root, url.searchParams.get('path'), req, res);
    } catch (error: any) {
      res.writeHead(error?.status || 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: error?.message || 'error' }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;

  try {
    const partial = await fetch(`http://127.0.0.1:${port}/?path=assets/clip.mp4`, {
      headers: { Range: 'bytes=4-9' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('content-range')).toBe('bytes 4-9/16');
    expect(await partial.text()).toBe('456789');

    const full = await fetch(`http://127.0.0.1:${port}/?path=assets/textures/hero.png`);
    expect(full.status).toBe(200);
    const etag = full.headers.get('etag');
    expect(etag).toBeTruthy();

    const cached = await fetch(`http://127.0.0.1:${port}/?path=assets/textures/hero.png`, {
      headers: { 'If-None-Match': etag! },
    });
    expect(cached.status).toBe(304);

    const traversal = await fetch(`http://127.0.0.1:${port}/?path=../secret.png`);
    expect(traversal.status).toBe(400);

    const gitRead = await fetch(`http://127.0.0.1:${port}/?path=.git/HEAD`);
    expect(gitRead.status).toBe(403);
  } finally {
    server.close();
  }
});

test('model preview manifest allowlists sibling model files only', () => {
  fs.writeFileSync(path.join(root, 'assets', 'models', 'ship.mdl'), Buffer.from('UMD2test'));
  fs.writeFileSync(path.join(root, 'assets', 'models', 'ship.png'), TINY_PNG);
  fs.writeFileSync(path.join(root, 'assets', 'models', 'notes.lua'), 'ignore me');

  const manifest = getProjectModelPreview(root, 'assets/models/ship.mdl');
  expect(manifest.model).toBe('ship.mdl');
  expect(manifest.files.map((f) => f.path).sort()).toEqual(['ship.mdl', 'ship.png']);

  const mdl = readProjectModelPreviewFile(root, 'assets/models/ship.mdl', 'ship.mdl');
  expect(mdl.bytes.toString()).toBe('UMD2test');
  expect(() => readProjectModelPreviewFile(root, 'assets/models/ship.mdl', 'notes.lua')).toThrow();
});

test('mkdir, rename, batch move, and batch delete handle paired .meta and safety boundaries', () => {
  const created = createProjectFolder(root, { dir: 'assets', name: 'archive' });
  expect(created.path).toBe('assets/archive');
  expect(fs.statSync(path.join(root, 'assets', 'archive')).isDirectory()).toBe(true);

  const renamed = renameProjectAsset(root, {
    path: 'assets/textures/hero.png',
    newName: 'knight.png',
    withMeta: true,
  });
  expect(renamed).toEqual({
    from: 'assets/textures/hero.png',
    to: 'assets/textures/knight.png',
    metaRenamed: true,
  });
  expect(fs.existsSync(path.join(root, 'assets', 'textures', 'knight.png.meta'))).toBe(true);
  expect(fs.existsSync(path.join(root, 'assets', 'textures', 'hero.png.meta'))).toBe(false);

  // Reject moving folder into itself/descendant
  const badMove = moveProjectAssets(root, {
    paths: ['assets'],
    targetDir: 'assets/archive',
  });
  expect(badMove.moved).toHaveLength(0);
  expect(badMove.errors).toHaveLength(1);

  // Batch move with paired .meta
  const moved = moveProjectAssets(root, {
    paths: ['assets/textures/knight.png'],
    targetDir: 'assets/archive',
    withMeta: true,
  });
  expect(moved.errors).toHaveLength(0);
  expect(moved.moved).toEqual([
    { from: 'assets/textures/knight.png', to: 'assets/archive/knight.png', metaMoved: true },
  ]);
  expect(fs.existsSync(path.join(root, 'assets', 'archive', 'knight.png.meta'))).toBe(true);

  // Protected path rejection + paired .meta deletion
  const deleted = deleteProjectAssets(root, {
    paths: ['.project', 'assets/archive/knight.png'],
    withMeta: true,
  });
  expect(deleted.errors).toHaveLength(1);
  expect(deleted.errors[0].path).toBe('.project');
  expect(deleted.deleted).toEqual([{ path: 'assets/archive/knight.png', metaDeleted: true }]);
  expect(fs.existsSync(path.join(root, 'assets', 'archive', 'knight.png'))).toBe(false);
  expect(fs.existsSync(path.join(root, 'assets', 'archive', 'knight.png.meta'))).toBe(false);
  expect(fs.existsSync(path.join(root, '.project'))).toBe(true);
});

test('getConsoleHtml includes project-assets navigation and valid inline console script', () => {
  expect(isWorkbenchPage('project-assets')).toBe(true);
  const html = getConsoleHtml();
  expect(html).toContain('data-page="project-assets"');
  expect(html).toContain('项目文件');
  expect(consoleScript.length).toBeGreaterThan(1000);
  expect(() => new Function(consoleScript)).not.toThrow();
});

test('blocks .project and .project/ subpaths across all read and write operations and hides dot entries by default', () => {
  fs.rmSync(path.join(root, '.project'), { force: true });
  fs.mkdirSync(path.join(root, '.project'), { recursive: true });
  fs.writeFileSync(path.join(root, '.project', 'config.json'), '{"secret":true}');
  fs.mkdirSync(path.join(root, '.custom-hidden'), { recursive: true });
  fs.mkdirSync(path.join(root, '.maker'), { recursive: true });

  const defaultRoot = listProjectAssets(root, new URLSearchParams('dir='));
  expect(defaultRoot.items.map((i) => i.name)).not.toContain('.custom-hidden');
  expect(defaultRoot.items.map((i) => i.name)).not.toContain('.maker');
  expect(defaultRoot.items.map((i) => i.name)).not.toContain('.project');

  const withHidden = listProjectAssets(root, new URLSearchParams('dir=&showHidden=1'));
  expect(withHidden.items.map((i) => i.name)).toContain('.custom-hidden');
  expect(withHidden.items.map((i) => i.name)).not.toContain('.maker');
  expect(withHidden.items.map((i) => i.name)).not.toContain('.project');

  const withHiddenAndReadOnly = listProjectAssets(
    root,
    new URLSearchParams('dir=&showHidden=1&showReadOnly=1')
  );
  expect(withHiddenAndReadOnly.items.map((i) => i.name)).toContain('.maker');
  expect(withHiddenAndReadOnly.items.map((i) => i.name)).not.toContain('.project');

  expect(() => listProjectAssets(root, new URLSearchParams('dir=.project'))).toThrow();
  expect(() => readProjectAssetText(root, '.project/config.json')).toThrow();
  expect(() => createProjectFolder(root, { dir: '.project', name: 'sub' })).toThrow();
  expect(() =>
    renameProjectAsset(root, { path: '.project/config.json', newName: 'other.json' })
  ).toThrow();

  expect(() =>
    moveProjectAssets(root, {
      paths: ['scripts/main.lua'],
      targetDir: '.project',
    })
  ).toThrow();
  expect(fs.existsSync(path.join(root, 'scripts', 'main.lua'))).toBe(true);
});

test('surfaces paired .meta deletion failure in errors instead of silently ignoring it', () => {
  const unlinkSpy = jest.spyOn(fs, 'unlinkSync').mockImplementationOnce(() => {
    throw new Error('EACCES mock');
  });
  try {
    const res = deleteProjectAssets(root, {
      paths: ['assets/textures/hero.png'],
      withMeta: true,
    });
    expect(res.deleted).toEqual([{ path: 'assets/textures/hero.png', metaDeleted: false }]);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].path).toBe('assets/textures/hero.png.meta');
    expect(res.errors[0].error).toContain('EACCES mock');
  } finally {
    unlinkSpy.mockRestore();
  }
});

test('marks ai-dev-kit and .gitignore directories read-only and blocks all mutations on them', () => {
  fs.mkdirSync(path.join(root, 'urhox-libs', 'UI'), { recursive: true });
  fs.writeFileSync(path.join(root, 'urhox-libs', 'UI', 'init.lua'), 'return {}');
  fs.mkdirSync(path.join(root, 'custom-ignored'), { recursive: true });
  fs.writeFileSync(path.join(root, 'custom-ignored', 'note.txt'), 'ignored');
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# agents');
  fs.writeFileSync(path.join(root, '.gitignore'), 'custom-ignored/\n*.log\n');

  const defaultRoot = listProjectAssets(root, new URLSearchParams('dir='));
  expect(defaultRoot.dirReadOnly).toBe(false);
  const defaultNames = defaultRoot.items.map((item) => item.name);
  expect(defaultNames).toContain('assets');
  expect(defaultNames).toContain('scripts');
  expect(defaultNames).not.toContain('urhox-libs');
  expect(defaultNames).not.toContain('custom-ignored');
  expect(defaultNames).not.toContain('AGENTS.md');

  const rootList = listProjectAssets(root, new URLSearchParams('dir=&showReadOnly=1'));
  expect(rootList.dirReadOnly).toBe(false);
  const byName = new Map(rootList.items.map((item) => [item.name, item]));
  expect(byName.get('assets')?.readonly).toBe(false);
  expect(byName.get('scripts')?.readonly).toBe(false);
  expect(byName.get('urhox-libs')?.readonly).toBe(true);
  expect(byName.get('custom-ignored')?.readonly).toBe(true);
  expect(byName.get('AGENTS.md')?.readonly).toBe(true);

  const devKitDir = listProjectAssets(root, new URLSearchParams('dir=urhox-libs'));
  expect(devKitDir.dirReadOnly).toBe(true);
  expect(devKitDir.items[0].readonly).toBe(true);

  const textRes = readProjectAssetText(root, 'urhox-libs/UI/init.lua');
  expect(textRes.readonly).toBe(true);

  // Block creating folder inside readonly dir or with reserved readonly name
  expect(() => createProjectFolder(root, { dir: 'urhox-libs', name: 'sub' })).toThrow();
  expect(() => createProjectFolder(root, { dir: 'custom-ignored', name: 'sub' })).toThrow();
  expect(() => createProjectFolder(root, { dir: '', name: 'engine-docs' })).toThrow();
  expect(() => createProjectFolder(root, { dir: '', name: 'URHOX-LIBS' })).toThrow();

  // Block renaming readonly file/dir or renaming into reserved readonly name
  expect(() =>
    renameProjectAsset(root, { path: 'urhox-libs/UI/init.lua', newName: 'hacked.lua' })
  ).toThrow();
  expect(() => renameProjectAsset(root, { path: 'AGENTS.md', newName: 'NOTES.md' })).toThrow();
  expect(() => renameProjectAsset(root, { path: 'scripts', newName: 'examples' })).toThrow();

  // Block moving into readonly dir
  expect(() =>
    moveProjectAssets(root, { paths: ['scripts/main.lua'], targetDir: 'urhox-libs' })
  ).toThrow();

  // Block moving out of readonly dir
  const moveOut = moveProjectAssets(root, {
    paths: ['urhox-libs/UI/init.lua', 'custom-ignored/note.txt'],
    targetDir: 'scripts',
  });
  expect(moveOut.moved).toHaveLength(0);
  expect(moveOut.errors).toHaveLength(2);

  // Block deleting readonly entries
  const delRes = deleteProjectAssets(root, {
    paths: ['urhox-libs/UI/init.lua', 'AGENTS.md', 'custom-ignored'],
  });
  expect(delRes.deleted).toHaveLength(0);
  expect(delRes.errors).toHaveLength(3);
  expect(fs.existsSync(path.join(root, 'urhox-libs', 'UI', 'init.lua'))).toBe(true);
  expect(fs.existsSync(path.join(root, 'AGENTS.md'))).toBe(true);
  expect(fs.existsSync(path.join(root, 'custom-ignored', 'note.txt'))).toBe(true);
});

test('blocks renaming, moving, or deleting a parent directory that contains a nested read-only entry', () => {
  fs.mkdirSync(path.join(root, 'assets', 'generated'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets', 'generated', 'cache.bin'), 'cache');
  fs.writeFileSync(path.join(root, '.gitignore'), 'assets/generated/\n');

  expect(() => renameProjectAsset(root, { path: 'assets', newName: 'assets-renamed' })).toThrow();

  const moveRes = moveProjectAssets(root, { paths: ['assets'], targetDir: 'scripts' });
  expect(moveRes.moved).toHaveLength(0);
  expect(moveRes.errors).toHaveLength(1);

  const delRes = deleteProjectAssets(root, { paths: ['assets'] });
  expect(delRes.deleted).toHaveLength(0);
  expect(delRes.errors).toHaveLength(1);
  expect(fs.existsSync(path.join(root, 'assets', 'generated', 'cache.bin'))).toBe(true);
});
