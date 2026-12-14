import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { runMakerCli } from '../../cli/commands.js';
import { ConsoleProjects } from '../../console/projects.js';
import { startConsoleServer } from '../../console/server.js';
import { checkMakerPythonEnvironmentAsync } from '../../system/python.js';
import { validateSvgAssetSpec } from '../controls.js';
import { SvgCanvasFiles } from '../files.js';
import { MAKER_SVG_HOST_CAPABILITIES } from '../pluginProtocol.js';
import { SVG_PARTICLE_RUNTIME_PATH } from '../particleContract.js';
import {
  parseCascadeEffectXml,
  rewriteCascadeEffectMaterialPaths,
  validateCascadeEffectXml,
} from '../particleXml.js';
import { closeCaptureBrowser, configureCaptureBrowserKeepAlive } from '../render.js';
import { exportUrhoXParticlePackage } from '../urhoxParticleExport.js';
import * as particleExport from '../urhoxParticleExport.js';
// @ts-expect-error pngjs does not ship declarations.
import pngjs from 'pngjs';

jest.mock('../../system/python.js', () => ({
  ...jest.requireActual('../../system/python.js'),
  checkMakerPythonEnvironmentAsync: jest.fn(),
}));

const xml =
  '<?xml version="1.0" encoding="utf-8"?>\n' +
  '<ParticleSystem version="2" warmupTime="0.4" warmupTickRate="0.05">' +
  '<!-- <Required material="keep.material"/> -->' +
  '<Emitter emitterName="Sprite &amp; frames" enabled="1">' +
  '<Required useLocalSpace="true" material=\'input/sprite.material\' subImagesHorizontal="2" subImagesVertical="1" interpolationMethod="Linear" emitterOrigin="0 1 0" emitterDuration="0.5" emitterDurationLow="0.2" emitterDurationUseRange="true"/>' +
  '<Spawn><Rate type="Constant" constant="15"/><RateScale type="Uniform" min="0.8" max="1"/><BurstScale type="UniformCurve">' +
  '<Point inVal="0" min="0.2" max="1"/><Point inVal="1" min="0.4" max="1"/></BurstScale>' +
  '<BurstList><Burst count="3" countLow="2" time="0.1"/></BurstList></Spawn>' +
  '<Modules><Module type="Lifetime"><Lifetime type="Uniform" min="0.2" max="1"/></Module>' +
  '<Module type="Size"><StartSize type="Constant" constant="1 1 1"/></Module>' +
  '<Module type="SubUV"><SubImageIndex type="ConstantCurve">' +
  '<Point inVal="0" outVal="0" interpMode="Linear"/><Point inVal="1" outVal="1" interpMode="Linear"/>' +
  '</SubImageIndex></Module></Modules></Emitter>' +
  '<Emitter emitterName="Ribbon" enabled="false"><Required material="ribbon.material"/>' +
  '<TypeDataRibbon maxParticleInTrailCount="32" renderAxis="CameraUp" clipSourceSegement="false" spawnInitialParticle="true"/>' +
  '<Modules><Module type="ColorOverLife" clampAlpha="true"><AlphaOverLife type="Constant" constant="1"/></Module>' +
  '<Module type="LocationPrimitiveBox"><StartExtents type="Constant" constant="1 1 1"/></Module>' +
  '</Modules></Emitter></ParticleSystem>';

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">' +
  '<defs><linearGradient id="color"><stop stop-color="red"/></linearGradient></defs>' +
  '<g id="sources" transform="translate(8 8)" display="none" style="visibility: hidden">' +
  '<rect id="frame-a" width="8" height="8" fill="url(#color)" visibility="hidden"/>' +
  '<rect id="frame-b" x="2" y="2" width="4" height="4" fill="#0000ff" style="display:none!important"/>' +
  '</g><rect id="plate" x="32" y="32" width="8" height="8" fill="#00ff00"/></svg>';

const spec = validateSvgAssetSpec({
  schema: 1,
  particle: {
    schema: 'urhox-cascade-v2',
    textures: [
      {
        material: 'sprite.material',
        blend: 'add',
        uvScroll: [0.25, -0.5],
        source: {
          kind: 'subuv',
          frameLayerIds: ['frame-a', 'frame-b'],
          grid: [2, 1],
          cell: 16,
          pivot: [12, 12],
        },
      },
      { material: 'ribbon.material', source: { kind: 'layer', layerId: 'frame-a', padding: 4 } },
    ],
    effects: [
      { id: 'sample', label: 'Sample', xml },
      { id: 'alternate', label: 'Alternate', fileName: 'alternate.effect', xml },
    ],
  },
});

test('parses Cascade sprite, ribbon, SubUV, spawn and curve fields in source order', () => {
  const effect = parseCascadeEffectXml(xml);
  expect(validateCascadeEffectXml(xml)).toEqual({ ok: true, diagnostics: [], effect });
  expect(effect).toMatchObject({ version: 2, warmupTime: 0.4, warmupTickRate: 0.05 });
  expect(effect.emitters[0]).toMatchObject({
    emitterName: 'Sprite & frames',
    enabled: true,
    required: {
      material: 'input/sprite.material',
      subImagesHorizontal: 2,
      emitterOrigin: [0, 1, 0],
    },
    spawn: {
      rate: { type: 'Constant', constant: 15 },
      rateScale: { type: 'Uniform', min: 0.8, max: 1 },
      burstScale: {
        type: 'UniformCurve',
        points: [
          { inVal: 0, min: 0.2, max: 1 },
          { inVal: 1, min: 0.4, max: 1 },
        ],
      },
      bursts: [{ count: 3, countLow: 2, time: 0.1 }],
    },
  });
  expect(effect.emitters[0].modules[2].distributions.SubImageIndex).toEqual({
    type: 'ConstantCurve',
    points: [
      { inVal: 0, outVal: 0, interpMode: 'Linear' },
      { inVal: 1, outVal: 1, interpMode: 'Linear' },
    ],
  });
  expect(effect.emitters[1]).toMatchObject({
    enabled: false,
    ribbon: { renderAxis: 'CameraUp', maxParticleInTrailCount: 32, clipSourceSegement: false },
  });
});

test.each([
  [xml.replace('<ParticleSystem version="2"', '<ParticleSystem version="1"'), 'ParticleSystem'],
  [xml.replace(" material='input/sprite.material'", ''), 'Emitter[1]/Required[1]'],
  [xml.replace('clampAlpha="true"', 'unknown="true"'), 'Emitter[2]/Modules[3]/Module[1]'],
  [xml.replace(' constant="15"', ' constant="15" constant="12"'), 'Emitter[1]/Spawn[2]/Rate[1]'],
  [xml.replace('inVal="1" outVal="1"', 'inVal="1"'), 'Module[3]/SubImageIndex[1]/Point[2]'],
  [xml.replace('Sprite &amp; frames', 'Sprite &invalid;'), 'Emitter[1]'],
  [
    xml.replace(
      '<ParticleSystem',
      '<!DOCTYPE ParticleSystem SYSTEM "https://example.invalid/test.dtd"><ParticleSystem'
    ),
    'ParticleSystem',
  ],
  [xml.replace('/></Module>', '/></Other>'), 'Module[1]'],
])('rejects invalid XML with a located diagnostic (%#)', (input, location) => {
  expect(() => parseCascadeEffectXml(input)).toThrow(
    expect.objectContaining({ status: 400, code: 'INVALID_PARTICLE_XML' })
  );
  expect(validateCascadeEffectXml(input)).toEqual({
    ok: false,
    diagnostics: [
      expect.objectContaining({
        code: 'INVALID_PARTICLE_XML',
        path: expect.stringContaining(location),
      }),
    ],
  });
});

test('rewrites only parsed Required material attributes and escapes both XML quote styles', () => {
  const paths: string[] = [];
  const material = 'Materials/A & "B" \'C\'.material';
  const rewritten = rewriteCascadeEffectMaterialPaths(xml, (reference) => {
    paths.push(reference);
    return material;
  });
  expect(paths).toEqual(['input/sprite.material', 'ribbon.material']);
  expect(rewritten).toContain('<!-- <Required material="keep.material"/> -->');
  expect(rewritten).toContain('A &amp; &quot;B&quot; &apos;C&apos;');
  expect(
    parseCascadeEffectXml(rewritten).emitters.map(({ required }) => required.material)
  ).toEqual([material, material]);
});

describe('particle delivery', () => {
  let root: string;
  let previousHome: string | undefined;
  const targetDir = 'assets/particles/sample';

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-particle-export-')));
    previousHome = process.env.TAPTAP_MAKER_HOME;
    process.env.TAPTAP_MAKER_HOME = path.join(root, 'maker-home');
    fs.mkdirSync(path.join(root, '.project'));
    fs.writeFileSync(
      path.join(root, '.project/project.json'),
      JSON.stringify({ id: 'particle-fixture', author: { id: 'particle-test' } })
    );
    jest.mocked(checkMakerPythonEnvironmentAsync).mockResolvedValue({
      ready: true,
      python:
        process.env.TAPTAP_MAKER_PYTHON_BIN ??
        (process.platform === 'win32' ? 'python' : 'python3'),
    } as Awaited<ReturnType<typeof checkMakerPythonEnvironmentAsync>>);
  });

  afterEach(async () => {
    configureCaptureBrowserKeepAlive(0);
    await closeCaptureBrowser();
    if (previousHome === undefined) delete process.env.TAPTAP_MAKER_HOME;
    else process.env.TAPTAP_MAKER_HOME = previousHome;
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('renders isolated layer and clipped SubUV cells, preserves shaders and official metadata on overwrite', async () => {
    configureCaptureBrowserKeepAlive(4000);
    const shaderDir = 'assets/Shaders/BLGL';
    const existing = path.join(root, shaderDir, 'ParticleAlpha.shader');
    const sentinel = '// Existing surface shader\n';
    fs.mkdirSync(path.dirname(existing), { recursive: true });
    fs.writeFileSync(existing, sentinel);
    const options = { projectRoot: root, targetDir, effectIds: ['sample'] };
    const result = await exportUrhoXParticlePackage(svg, spec, options);
    const read = (file: string) => fs.readFileSync(path.join(root, file));
    expect(result.effects.map(({ id }) => id)).toEqual(['sample']);
    expect(result.shaders).toEqual([shaderDir + '/ParticleAdd.shader']);
    expect(fs.readFileSync(existing, 'utf8')).toBe(sentinel);
    expect(read(result.shaders[0]).toString()).toMatch(/shading_model_particle_unlit, blend_add/);
    expect(result.meta).toMatchObject({ success: true });
    const [sprite, ribbon] = result.materials;
    const atlas = pngjs.PNG.sync.read(read(sprite.texturePath));
    const layer = pngjs.PNG.sync.read(read(ribbon.texturePath));
    const pixel = (image: { data: Buffer; width: number }, x: number, y: number) => {
      const start = (y * image.width + x) * 4;
      return [...image.data.subarray(start, start + 4)];
    };
    expect([atlas.width, atlas.height, layer.width, layer.height]).toEqual([32, 16, 16, 16]);
    expect(pixel(atlas, 8, 8)).toEqual([255, 0, 0, 255]);
    expect(pixel(atlas, 24, 8)).toEqual([0, 0, 255, 255]);
    expect(pixel(atlas, 16, 8)[3]).toBe(0);
    expect(pixel(layer, 8, 8)).toEqual([255, 0, 0, 255]);
    expect(pixel(layer, 0, 0)[3]).toBe(0);
    expect(read(sprite.path).toString()).toContain(
      '<surfaceparameter name="uv_scroll" value="0.25 -0.5" />'
    );
    expect(read(sprite.path).toString()).toContain('texture="' + sprite.texturePath.slice(7) + '"');
    expect(read(ribbon.path).toString()).toContain('Shaders/BLGL/ParticleAlpha.shader');
    expect(
      parseCascadeEffectXml(read(result.effects[0].path).toString()).emitters.map(
        ({ required }) => required.material
      )
    ).toEqual(result.materials.map(({ path }) => path.slice(7)));
    const files = result.files.filter((file) => file.startsWith(targetDir + '/'));
    const metadata = files.map((file) => read(file + '.meta'));
    for (const original of metadata)
      expect(JSON.parse(original.toString()).uuid).toMatch(/^[A-Za-z0-9_-]{24}$/);
    const addShader = read(result.shaders[0]);
    const savedShaderMeta = read(result.shaders[0] + '.meta');

    await expect(exportUrhoXParticlePackage(svg, spec, options)).rejects.toMatchObject({
      status: 409,
      code: 'TARGET_EXISTS',
    });
    const oldUnrelatedFile = path.join(root, targetDir, 'notes.txt');
    fs.writeFileSync(oldUnrelatedFile, 'Preserve');
    const overwritten = await exportUrhoXParticlePackage(svg, spec, {
      ...options,
      overwrite: true,
    });
    expect(overwritten.shaders).toEqual([]);
    expect(files.map((file) => read(file + '.meta'))).toEqual(metadata);
    expect(fs.readFileSync(oldUnrelatedFile, 'utf8')).toBe('Preserve');
    expect(read(result.shaders[0])).toEqual(addShader);
    expect(read(result.shaders[0] + '.meta')).toEqual(savedShaderMeta);

    const damagedMeta = path.join(root, result.effects[0].path + '.meta');
    const savedEffect = read(result.effects[0].path);
    fs.writeFileSync(damagedMeta, '{}');
    await expect(
      exportUrhoXParticlePackage(svg, spec, {
        ...options,
        overwrite: true,
        shaderDir: 'assets/Additional/Shaders',
      })
    ).rejects.toMatchObject({ code: 'RESOURCE_META_FAILED' });
    expect(read(result.effects[0].path)).toEqual(savedEffect);
    expect(fs.readFileSync(damagedMeta, 'utf8')).toBe('{}');
    expect(fs.existsSync(path.join(root, 'assets/Additional'))).toBe(false);
    expect(fs.readdirSync(path.join(root, 'assets/particles'))).toEqual(['sample']);
  }, 60_000);

  test('rejects traversal, directory junctions, missing specs and invalid selections before publishing', async () => {
    const options = { projectRoot: root, targetDir };
    const delivery = (
      extra: Partial<typeof options> & { shaderDir?: string; effectIds?: string[] }
    ) => exportUrhoXParticlePackage(svg, spec, { ...options, ...extra });
    await expect(delivery({ targetDir: 'assets/../outside' })).rejects.toMatchObject({
      code: 'UNSAFE_PATH',
    });
    await expect(delivery({ shaderDir: 'outside/shaders' })).rejects.toMatchObject({
      code: 'UNSAFE_PATH',
    });
    fs.mkdirSync(path.join(root, 'assets'));
    fs.mkdirSync(path.join(root, 'outside'));
    fs.symlinkSync(path.join(root, 'outside'), path.join(root, 'assets/linked'), 'junction');
    await expect(delivery({ targetDir: 'assets/linked/package' })).rejects.toMatchObject({
      code: 'UNSAFE_PATH',
    });
    await expect(delivery({ shaderDir: 'assets/linked/shaders' })).rejects.toMatchObject({
      code: 'UNSAFE_PATH',
    });
    const legacySvg = svg.replace(
      '</svg>',
      '<g id="urhox_atlas_sources" data-urhox-schema="cascade-v2">' +
        '<metadata data-urhox-effect="sample"><![CDATA[' +
        xml +
        ']]></metadata></g></svg>'
    );
    await expect(exportUrhoXParticlePackage(legacySvg, undefined, options)).rejects.toMatchObject({
      code: 'NO_PARTICLE_SPEC',
    });
    await expect(delivery({ effectIds: ['missing'] })).rejects.toMatchObject({
      code: 'EFFECT_NOT_FOUND',
    });
    const withoutTextures = { ...spec, particle: { ...spec.particle!, textures: [] } };
    await expect(exportUrhoXParticlePackage(svg, withoutTextures, options)).rejects.toMatchObject({
      code: 'MISSING_PARTICLE_TEXTURE',
    });
    expect(fs.readdirSync(path.join(root, 'outside'))).toEqual([]);
    expect(fs.existsSync(path.join(root, targetDir))).toBe(false);
  });

  test('serves the particle script to a sandbox and keeps the plugin policy scoped', async () => {
    const registry = new ConsoleProjects(path.join(root, 'registry.json'));
    fs.mkdirSync(path.join(root, '.maker-mcp'));
    fs.writeFileSync(
      path.join(root, '.maker-mcp/config.json'),
      JSON.stringify({ project_id: 'particle-fixture' })
    );
    const project = registry.add(root);
    const store = new SvgCanvasFiles({
      mode: 'standalone',
      baseDir: path.join(process.env.TAPTAP_MAKER_HOME!, 'svg-canvases'),
    });
    const canvas = await store.create('Particles');
    const { node } = await store.importSvgContent(canvas.id, { content: svg, spec });
    await store.savePlugin(canvas.id, {
      id: 'sample',
      name: 'Sample',
      files: { 'index.html': '<p>Sample</p>' },
    });
    const projectStore = new SvgCanvasFiles({ mode: 'project', projectRoot: root });
    const projectCanvas = await projectStore.create('Particles');
    const { node: projectNode } = await projectStore.importSvgContent(projectCanvas.id, {
      content: svg,
      spec,
    });
    const consoleServer = await startConsoleServer({
      registry,
      execute: async () => ({ ok: true }),
      html: '',
      version: 'test',
      historyFile: path.join(root, 'history.json'),
    });
    try {
      const runtime = consoleServer.origin + SVG_PARTICLE_RUNTIME_PATH;
      const response = await fetch(runtime, {
        headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/^application\/javascript/);
      expect(response.headers.get('access-control-allow-origin')).toBe('null');
      const code = await response.text();
      expect(code).toContain('MakerCascadeParticleRuntime');
      expect(() => new vm.Script(code)).not.toThrow();
      const head = await fetch(runtime, { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe('');
      expect(
        (await fetch(runtime, { headers: { Origin: 'https://example.invalid' } })).status
      ).toBe(403);
      const canvasUrl = consoleServer.origin + '/api/svg-editor/canvases/' + canvas.id;
      const plugin = await fetch(canvasUrl + '/plugins/sample');
      expect(plugin.status).toBe(200);
      const policy = plugin.headers.get('content-security-policy')?.split('; ');
      expect(policy).toContain('sandbox allow-scripts');
      expect(policy?.filter((part) => part.includes(SVG_PARTICLE_RUNTIME_PATH))).toEqual([
        expect.stringMatching(/^script-src /),
      ]);
      expect(MAKER_SVG_HOST_CAPABILITIES).toContain('cascade-particle-v2');
      const denied = await fetch(canvasUrl + '/artboards/' + node.id + '/export-urhox-particle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: consoleServer.origin },
        body: JSON.stringify({ targetDir, projectRoot: root }),
      });
      expect(denied.status).toBe(400);
      expect(await denied.json()).toMatchObject({ code: 'NO_PROJECT' });
      const projectUrl =
        consoleServer.origin +
        '/api/projects/' +
        project.key +
        '/svg-editor/canvases/' +
        projectCanvas.id;
      const expectedRevision = (await projectStore.get(projectCanvas.id)).revision;
      const exportSpy = jest.spyOn(particleExport, 'exportArtboardParticlePackage');
      const delivery = await fetch(
        projectUrl + '/artboards/' + projectNode.id + '/export-urhox-particle',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: consoleServer.origin },
          body: JSON.stringify({
            targetDir,
            expectedRevision,
            writeMeta: false,
            includeShaders: false,
            projectRoot: path.join(root, 'unverified'),
          }),
        }
      )
        .then((response) => {
          expect(exportSpy).toHaveBeenCalledWith(
            expect.any(SvgCanvasFiles),
            projectCanvas.id,
            projectNode.id,
            { targetDir, expectedRevision, writeMeta: false, includeShaders: false }
          );
          return response;
        })
        .finally(() => exportSpy.mockRestore());
      expect(delivery.status).toBe(200);
      expect(await delivery.json()).toMatchObject({
        targetDir,
        effects: [{ id: 'sample' }, { id: 'alternate' }],
        shaders: [],
        meta: null,
      });
      expect(fs.existsSync(path.join(root, targetDir, 'sample.effect'))).toBe(true);
      expect(fs.existsSync(path.join(root, targetDir, 'sample.effect.meta'))).toBe(false);
      const alias = await fetch(projectUrl + '/nodes/' + projectNode.id + '/export-particle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: consoleServer.origin },
        body: JSON.stringify({ targetDir, expectedRevision, overwrite: false }),
      });
      expect(alias.status).toBe(409);
      expect(await alias.json()).toMatchObject({ code: 'TARGET_EXISTS' });
      const stdout = jest.spyOn(process.stdout, 'write').mockReturnValue(true);
      const cliTarget = 'assets/particles/cli';
      try {
        await runMakerCli([
          'svg',
          'export-particle',
          '--target-dir',
          root,
          '--canvas-id',
          projectCanvas.id,
          '--node-id',
          projectNode.id,
          '--out',
          cliTarget,
          '--no-meta=true',
          '--include-shaders=false',
          '--json',
        ]);
        expect(
          JSON.parse(stdout.mock.calls.map(([chunk]) => String(chunk)).join(''))
        ).toMatchObject({
          ok: true,
          shaders: [],
        });
      } finally {
        stdout.mockRestore();
      }
      expect(fs.existsSync(path.join(root, cliTarget, 'sample.effect'))).toBe(true);
      expect(fs.existsSync(path.join(root, 'assets/Shaders'))).toBe(false);
    } finally {
      await consoleServer.close();
    }
  }, 20_000);
});
