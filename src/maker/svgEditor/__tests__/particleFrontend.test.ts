import {
  collectHiddenParticleSourceLayerIds,
  extractLegacyCascadeParticleSpec,
  findParticleTextureBinding,
  normalizeParticleMaterialKey,
  SVG_PARTICLE_SCHEMA,
  validateSvgParticleSpec,
} from '../particleContract.js';
import { CascadeParticleSimulator, compileCascadeEffectXml } from '../particleSim.js';
import { createParticleRenderer, type ParticleMaterialVisual } from '../particleRenderer.js';
import { validateSvgAssetSpec } from '../controls.js';

const SAMPLE_SPRITE_AND_RIBBON_XML = `<?xml version="1.0" encoding="utf-8"?>
<ParticleSystem version="2">
  <Emitter emitterName="TrailRibbon">
    <Required material="Effects/Demo/Ribbon.material" useLocalSpace="false" screenAlignment="Square" emitterDuration="1" emitterLoops="0" />
    <Spawn>
      <Rate type="Constant" constant="40" />
    </Spawn>
    <TypeDataRibbon maxParticleInTrailCount="24" renderAxis="CameraUp" tilingDistance="0.5" spawnInitialParticle="true" />
    <Modules>
      <Module type="Lifetime">
        <Lifetime type="Constant" constant="0.4" />
      </Module>
      <Module type="Size">
        <StartSize type="Constant" constant="0.2 0.2 0.2" />
      </Module>
      <Module type="ColorOverLife">
        <ColorOverLife type="ConstantCurve">
          <Point inVal="0" outVal="1 1 1" />
          <Point inVal="1" outVal="1 0.5 0.2" />
        </ColorOverLife>
        <AlphaOverLife type="ConstantCurve">
          <Point inVal="0" outVal="1" />
          <Point inVal="1" outVal="0" />
        </AlphaOverLife>
      </Module>
    </Modules>
  </Emitter>
  <Emitter emitterName="SparkSubUV">
    <Required material="Effects/Demo/Spark.material" useLocalSpace="false" screenAlignment="Velocity" emitterDuration="1" emitterLoops="0" subImagesHorizontal="2" subImagesVertical="2" interpolationMethod="LinearBlend" />
    <Spawn>
      <Rate type="Constant" constant="20" />
      <BurstList>
        <Burst count="6" time="0" />
      </BurstList>
    </Spawn>
    <Modules>
      <Module type="Lifetime">
        <Lifetime type="Uniform" min="0.4" max="0.6" />
      </Module>
      <Module type="Size">
        <StartSize type="Constant" constant="0.3 0.3 0.3" />
      </Module>
      <Module type="Velocity">
        <StartVelocity type="Uniform" min="-1 1 0" max="1 2 0" />
      </Module>
      <Module type="Acceleration" alwaysInWorldSpace="true">
        <Acceleration type="Constant" constant="0 -4 0" />
      </Module>
    </Modules>
  </Emitter>
</ParticleSystem>`;

describe('SVG Canvas 2D Particle Contract & Frontend Runtime', () => {
  test('validates SvgParticleSpec through validateSvgAssetSpec and collects hidden source layers', () => {
    const spec = validateSvgAssetSpec({
      schema: 1,
      controls: [],
      particle: {
        schema: SVG_PARTICLE_SCHEMA,
        ppm: 120,
        defaultEffectId: 'main',
        textures: [
          {
            material: 'Effects/Demo/Ribbon.material',
            source: { kind: 'layer', layerId: 'tex_ribbon', padding: 4 },
            blend: 'add',
            uvScroll: [0.5, 0],
            hideSourceInPreview: true,
          },
          {
            material: 'Effects/Demo/Spark.material',
            source: {
              kind: 'subuv',
              frameLayerIds: ['f0', 'f1', 'f2', 'f3'],
              grid: [2, 2],
              cell: 64,
              pivot: [32, 32],
            },
            blend: 'alpha',
          },
        ],
        effects: [
          {
            id: 'main',
            label: '主粒子',
            fileName: 'Main.effect',
            xml: SAMPLE_SPRITE_AND_RIBBON_XML,
            mount: { mode: 'layer-anchor', layerId: 'moving_anchor', layerOrder: 'front' },
            trigger: { mode: 'loop' },
          },
        ],
      },
    });

    expect(spec.particle?.schema).toBe(SVG_PARTICLE_SCHEMA);
    expect(spec.particle?.ppm).toBe(120);
    expect(findParticleTextureBinding(spec.particle!.textures, 'Ribbon.material')?.blend).toBe(
      'add'
    );
    const hidden = collectHiddenParticleSourceLayerIds(spec.particle);
    expect(Array.from(hidden).sort()).toEqual(['f0', 'f1', 'f2', 'f3', 'tex_ribbon']);
  });

  test('rejects invalid particle spec fields', () => {
    expect(() =>
      validateSvgParticleSpec({
        schema: SVG_PARTICLE_SCHEMA,
        textures: [
          {
            material: '../evil.material',
            source: { kind: 'layer', layerId: 'a' },
            blend: 'alpha',
          },
        ],
        effects: [{ id: 'e1', label: 'E1', xml: SAMPLE_SPRITE_AND_RIBBON_XML }],
      })
    ).toThrow(/非法路径/);

    expect(() =>
      validateSvgParticleSpec({
        schema: SVG_PARTICLE_SCHEMA,
        textures: [
          {
            material: 'Sub.material',
            source: {
              kind: 'subuv',
              frameLayerIds: ['f0', 'f1'],
              grid: [2, 2],
              cell: 64,
              pivot: [0, 0],
            },
            blend: 'alpha',
          },
        ],
        effects: [{ id: 'e1', label: 'E1', xml: SAMPLE_SPRITE_AND_RIBBON_XML }],
      })
    ).toThrow(/行列乘积/);
  });

  test('extracts legacy inline urhox_atlas_sources cascade-v2 metadata seamlessly', () => {
    const legacySvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
      <g id="droplet_src"><circle cx="16" cy="16" r="8" fill="#fa0"/></g>
      <g id="urhox_atlas_sources" data-urhox-schema="cascade-v2" data-urhox-ppm="100" display="none">
        <g data-urhox-material="Effects/Demo/Ribbon.material" data-urhox-tex-from="droplet_src" data-urhox-blend="add" />
        <metadata data-urhox-effect="flight" data-urhox-label="飞行拖尾"><![CDATA[${SAMPLE_SPRITE_AND_RIBBON_XML}]]></metadata>
      </g>
    </svg>`;
    const extracted = extractLegacyCascadeParticleSpec(legacySvg);
    expect(extracted).toBeDefined();
    expect(extracted?.textures).toHaveLength(1);
    expect(extracted?.textures[0].source).toEqual({
      kind: 'layer',
      layerId: 'droplet_src',
      padding: 2,
    });
    expect(extracted?.effects[0].id).toBe('flight');
  });

  test('validates explicit layer texture crops and output dimensions', () => {
    const source = {
      kind: 'layer',
      layerId: 'trail',
      viewBox: [124, 102, 68, 36],
      width: 256,
      height: 64,
    };
    const rawSpec = {
      schema: SVG_PARTICLE_SCHEMA,
      textures: [{ material: 'Effects/Demo/Ribbon.material', source }],
      effects: [{ id: 'sample', label: 'Sample', xml: SAMPLE_SPRITE_AND_RIBBON_XML }],
    };
    expect(validateSvgParticleSpec(rawSpec).textures[0].source).toEqual(source);
    expect(() =>
      validateSvgParticleSpec({
        ...rawSpec,
        textures: [{ ...rawSpec.textures[0], source: { ...source, viewBox: [124, 102, 0, 36] } }],
      })
    ).toThrow(/viewBox/);
  });

  test('simulates Sprite, Ribbon, SubUV LinearBlend, and deterministic seek/reset', () => {
    const compiled = compileCascadeEffectXml(SAMPLE_SPRITE_AND_RIBBON_XML);
    expect(compiled.emitters).toHaveLength(2);

    const simA = new CascadeParticleSimulator(compiled, {
      ppm: 100,
      pose: { x: 100, y: 120, angle: 0 },
      seed: 42,
    });
    const simB = new CascadeParticleSimulator(compiled, {
      ppm: 100,
      pose: { x: 100, y: 120, angle: 0 },
      seed: 42,
    });

    simA.seek(0.25, (t) => ({ x: 100 + t * 120, y: 120, angle: 0 }));
    simB.seek(0.25, (t) => ({ x: 100 + t * 120, y: 120, angle: 0 }));

    const materials = new Map<string, ParticleMaterialVisual>();
    const fakeImg = {
      complete: true,
      naturalWidth: 64,
      naturalHeight: 64,
    } as unknown as HTMLImageElement;
    materials.set(normalizeParticleMaterialKey('Effects/Demo/Ribbon.material'), {
      image: fakeImg,
      blend: 'add',
      version: 1,
    });
    materials.set(normalizeParticleMaterialKey('Effects/Demo/Spark.material'), {
      image: fakeImg,
      blend: 'alpha',
      version: 1,
    });

    const frameA = simA.collectDrawFrame(materials, 512, 512, 1);
    const frameB = simB.collectDrawFrame(materials, 512, 512, 1);

    expect(frameA.ribbons.length).toBe(1);
    expect(frameA.ribbons[0].samples.length).toBeGreaterThanOrEqual(2);
    expect(frameA.sprites.length).toBeGreaterThan(0);
    expect(frameA.sprites[0].cols).toBe(2);
    expect(frameA.sprites[0].rows).toBe(2);
    expect(frameA.sprites[0].x).toBeCloseTo(frameB.sprites[0].x, 6);
    expect(frameA.sprites[0].y).toBeCloseTo(frameB.sprites[0].y, 6);

    // Emitter toggle & overrides work without throwing.
    simA.setEmitterEnabled('SparkSubUV', false);
    simA.setOverrides({ sizeScale: 2, rateScale: 1.5 });
    simA.step(0.1);
    expect(simA.getStats().emitters.find((e) => e.name === 'SparkSubUV')?.enabled).toBe(false);
  });

  test('Canvas2D fallback renderer draws frames and disposes cleanly', () => {
    const drawImage = jest.fn();
    const clearRect = jest.fn();
    const fakeCtx = {
      setTransform: jest.fn(),
      clearRect,
      save: jest.fn(),
      restore: jest.fn(),
      translate: jest.fn(),
      rotate: jest.fn(),
      drawImage,
      beginPath: jest.fn(),
      moveTo: jest.fn(),
      lineTo: jest.fn(),
      stroke: jest.fn(),
      globalCompositeOperation: 'source-over',
      globalAlpha: 1,
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'round',
    };
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: (kind: string) => (kind === '2d' ? fakeCtx : null),
    } as unknown as HTMLCanvasElement;

    const renderer = createParticleRenderer(fakeCanvas);
    expect(renderer.backend).toBe('canvas2d');

    const fakeImg = {
      complete: true,
      naturalWidth: 64,
      naturalHeight: 64,
    } as unknown as HTMLImageElement;
    const materials = new Map<string, ParticleMaterialVisual>([
      ['spark.material', { image: fakeImg, blend: 'add', version: 1 }],
    ]);

    renderer.render({
      width: 256,
      height: 256,
      dpr: 2,
      timeSec: 0.2,
      materials,
      ribbons: [],
      sprites: [
        {
          materialKey: 'spark.material',
          x: 128,
          y: 128,
          width: 32,
          height: 32,
          angle: 0.5,
          color: [1, 0.8, 0.4],
          alpha: 0.9,
          cols: 1,
          rows: 1,
          frameA: -1,
          frameB: -1,
          frameBlend: 0,
        },
      ],
    });
    expect(fakeCanvas.width).toBe(512);
    expect(fakeCanvas.height).toBe(512);
    expect(clearRect).toHaveBeenCalled();
    expect(drawImage).toHaveBeenCalledTimes(1);
    renderer.dispose();
  });

  test('P0 regressions: explicit SubImageIndex=0 stays at frame 0 and seek reaches 15s without 10s truncation', () => {
    const xmlWithZeroSubUv = `<?xml version="1.0" encoding="utf-8"?>
<ParticleSystem version="2">
  <Emitter emitterName="ZeroSubUv">
    <Required material="Spark.material" emitterDuration="2" emitterLoops="0" subImagesHorizontal="2" subImagesVertical="2" interpolationMethod="Linear" />
    <Spawn>
      <BurstList><Burst count="2" time="0" /></BurstList>
    </Spawn>
    <Modules>
      <Module type="Lifetime"><Lifetime type="Constant" constant="1" /></Module>
      <Module type="Size"><StartSize type="Constant" constant="0.3 0.3 0.3" /></Module>
      <Module type="SubUV"><SubImageIndex type="Constant" constant="0" /></Module>
    </Modules>
  </Emitter>
</ParticleSystem>`;
    const sim = new CascadeParticleSimulator(xmlWithZeroSubUv, { ppm: 100, seed: 7 });
    sim.seek(0.65);
    const fakeImg = {
      complete: true,
      naturalWidth: 64,
      naturalHeight: 64,
    } as unknown as HTMLImageElement;
    const materials = new Map<string, ParticleMaterialVisual>([
      ['spark.material', { image: fakeImg, blend: 'alpha', version: 1 }],
    ]);
    const frame = sim.collectDrawFrame(materials, 256, 256, 1);
    expect(frame.sprites.length).toBeGreaterThan(0);
    expect(frame.sprites[0].frameA).toBe(0);

    // Seeking beyond 10s (e.g. 15s) advances simulation clock all the way to 15s.
    sim.seek(15);
    expect(sim.getStats().timeSec).toBeCloseTo(15, 2);
  });
});
