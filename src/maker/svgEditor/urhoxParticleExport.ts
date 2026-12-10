import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { generateResourceMeta } from '../resourceMeta.js';
import { claimRecoveryMutex } from '../system/recoveryMutex.js';
import type { SvgAssetSpec } from './controls.js';
import type { SvgCanvasFiles } from './files.js';
import { SvgStoreError } from './model.js';
import {
  findParticleTextureBinding,
  PARTICLE_LIMITS,
  validateSvgParticleSpec,
  type SvgParticleTextureSource,
  type UrhoXParticleExportOptions,
  type UrhoXParticleExportResult,
} from './particleContract.js';
import { parseCascadeEffectXml, rewriteCascadeEffectMaterialPaths } from './particleXml.js';
import { withTransparentSvgFrames } from './render.js';
import { inspectSvgContent, inspectSvgGeometryAnchors } from './svgInfo.js';
import { isSvgElement, parseSvgXml, SVG_NS, xmlValue, type XmlElement } from './svgXml.js';

const DEFAULT_SHADER_DIR = 'assets/Shaders/BLGL';
const MAX_BYTES = 256 * 1024 * 1024;
const namePattern = /^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,119}$/u;
const windowsDevice = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const shaders = [
  { name: 'ParticleAlpha.shader', blend: 'blend_mix' },
  { name: 'ParticleAdd.shader', blend: 'blend_add' },
];

function unsafe(): never {
  throw new SvgStoreError(
    '粒子交付路径须位于已确认项目 assets/ 下的普通目录。',
    400,
    'UNSAFE_PATH'
  );
}

function assetParts(value: string): string[] {
  if (typeof value !== 'string') unsafe();
  const parts = value.trim().replace(/\\/g, '/').split('/');
  if (
    parts[0] !== 'assets' ||
    parts.length < 2 ||
    parts.length > 16 ||
    parts.some((part) => !namePattern.test(part) || /[. ]$/.test(part) || windowsDevice.test(part))
  )
    unsafe();
  return parts;
}

function stat(file: string) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

/** Walk each parent before touching it, including junctions and dangling links. */
function directory(root: string, parts: string[], create = false): string {
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    let info = stat(current);
    if (!info && create) {
      fs.mkdirSync(current);
      info = stat(current);
    }
    if (info && (!info.isDirectory() || path.relative(current, fs.realpathSync(current)))) unsafe();
  }
  return current;
}

function regularFile(file: string) {
  const info = stat(file);
  if (info && (!info.isFile() || path.relative(file, fs.realpathSync(file)))) unsafe();
  return info;
}

function checkTarget(root: string, parts: string[], overwrite: boolean): boolean {
  const existing = Boolean(stat(directory(root, parts)));
  if (existing && !overwrite) {
    throw new SvgStoreError('粒子交付目录已存在。请确认覆盖或选择其他目标。', 409, 'TARGET_EXISTS');
  }
  return existing;
}

/** Copy the original package and record its identity for the final overwrite check. */
function inventory(source: string, copyTo?: string): string[] {
  let bytes = 0;
  const entries: string[] = [];
  function walk(from: string, to: string | undefined, depth: number) {
    if (depth > 24) unsafe();
    for (const name of fs.readdirSync(from)) {
      const file = path.join(from, name);
      const destination = to && path.join(to, name);
      const info = stat(file);
      if (!info || (!info.isFile() && !info.isDirectory())) unsafe();
      entries.push(
        JSON.stringify([
          path.relative(source, file),
          info.dev,
          info.ino,
          info.size,
          info.mtimeMs,
          info.ctimeMs,
        ])
      );
      if (info.isFile()) bytes += info.size;
      if (entries.length > 5000 || bytes > MAX_BYTES) {
        throw new SvgStoreError('现有粒子交付目录过大，无法安全保留原文件。', 413, 'STORAGE_LIMIT');
      }
      if (info.isDirectory()) {
        if (destination) fs.mkdirSync(destination);
        walk(file, destination, depth + 1);
      } else if (destination) fs.copyFileSync(file, destination, fs.constants.COPYFILE_EXCL);
    }
  }
  walk(source, copyTo, 0);
  return entries.sort();
}

function xmlAttr(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function openLayer(element: XmlElement, root: XmlElement, omit: ReadonlySet<string> = new Set()) {
  const attrs: string[] = [];
  for (const [name, { value }] of element.attrs) {
    if (
      omit.has(name) ||
      (name === 'display' && /^\s*none\s*$/i.test(value)) ||
      (name === 'visibility' && /^\s*(hidden|collapse)\s*$/i.test(value))
    )
      continue;
    const cleaned =
      name === 'style'
        ? value.replace(
            /(^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:!important\s*)?(?=;|$)/gi,
            '$1'
          )
        : value;
    attrs.push(' ' + name + '="' + xmlAttr(cleaned) + '"');
  }
  if (element === root && !root.attrs.has('xmlns')) attrs.push(' xmlns="' + SVG_NS + '"');
  return '<' + element.name + attrs.join('');
}

const nonDrawing = new Set([
  'defs',
  'metadata',
  'style',
  'script',
  'symbol',
  'clipPath',
  'mask',
  'pattern',
  'marker',
  'foreignObject',
]);
const textureRootAttributes = new Set(['width', 'height', 'viewBox', 'x', 'y', 'overflow']);

function textureSource(svg: string) {
  const { root, elements } = parseSvgXml(svg);
  const viewBox = inspectSvgContent(svg).viewBox;
  const boardBounds = {
    x: viewBox.minX,
    y: viewBox.minY,
    width: viewBox.width,
    height: viewBox.height,
  };
  const byId = new Map<string, XmlElement[]>();
  const definitions: string[] = [];
  const included = new Set<XmlElement>();
  for (const element of elements) {
    if (!isSvgElement(element, root)) continue;
    for (const id of new Set([xmlValue(element, 'id'), xmlValue(element, 'data-orig-id')])) {
      if (!id) continue;
      const matches = byId.get(id);
      if (matches) matches.push(element);
      else byId.set(id, [element]);
    }
    if (element.parent && included.has(element.parent)) included.add(element);
    else if (element.localName === 'defs' || element.localName === 'style') {
      included.add(element);
      definitions.push(svg.slice(element.start, element.end));
    }
  }
  const openRoot = openLayer(root, root, textureRootAttributes);
  const croppedRoot = openLayer(
    root,
    root,
    new Set([...textureRootAttributes, 'preserveAspectRatio'])
  );
  const frame = (
    width: number,
    height: number,
    bounds: number[],
    content: string,
    cropped = false
  ) => ({
    width,
    height,
    svg:
      (cropped ? croppedRoot + ' preserveAspectRatio="none"' : openRoot) +
      ' width="' +
      width +
      '" height="' +
      height +
      '" viewBox="' +
      bounds.join(' ') +
      '">' +
      definitions.join('') +
      content +
      '</' +
      root.name +
      '>',
  });

  function extract(layerId: string): string {
    const matches = byId.get(layerId);
    const source = matches?.length === 1 ? matches[0] : undefined;
    const missing = () =>
      new SvgStoreError(
        '找不到唯一可绘制的贴图源图层 ' + layerId + '。',
        400,
        'INVALID_PARTICLE_LAYER'
      );
    if (!source || source === root) throw missing();
    for (let parent: XmlElement | undefined = source; parent; parent = parent.parent) {
      if (!isSvgElement(parent, root) || nonDrawing.has(parent.localName)) throw missing();
    }
    let content =
      openLayer(source, root) +
      (source.selfClosing ? '/>' : '>' + svg.slice(source.openEnd, source.end));
    for (let parent = source.parent; parent && parent !== root; parent = parent.parent) {
      content = openLayer(parent, root) + '>' + content + '</' + parent.name + '>';
    }
    return content;
  }

  return (source: SvgParticleTextureSource) => {
    if (source.kind === 'layer') {
      const content = extract(source.layerId);
      let box = source.viewBox;
      if (!box) {
        const bounds =
          inspectSvgGeometryAnchors(svg, { layerIds: [source.layerId] })[0]?.bboxRoot ??
          boardBounds;
        const padding = source.padding ?? 2;
        const x = Math.floor(bounds.x) - padding;
        const y = Math.floor(bounds.y) - padding;
        box = [
          x,
          y,
          Math.max(1, Math.ceil(bounds.x + bounds.width) + padding - x),
          Math.max(1, Math.ceil(bounds.y + bounds.height) + padding - y),
        ];
      }
      const [, , width, height] = box;
      const scale = Math.min(1, PARTICLE_LIMITS.maxTextureDimension / Math.max(width, height));
      return frame(
        source.width ?? Math.max(1, Math.round(width * scale)),
        source.height ?? Math.max(1, Math.round(height * scale)),
        box,
        content,
        Boolean(source.viewBox)
      );
    }
    const [cols, rows] = source.grid;
    const { cell, pivot } = source;
    const width = cols * cell;
    const height = rows * cell;
    const cellBox = [pivot[0] - cell / 2, pivot[1] - cell / 2, cell, cell].join(' ');
    const cells = source.frameLayerIds.map(
      (layerId, i) =>
        '<svg xmlns="' +
        SVG_NS +
        '" x="' +
        (i % cols) * cell +
        '" y="' +
        Math.floor(i / cols) * cell +
        '" width="' +
        cell +
        '" height="' +
        cell +
        '" viewBox="' +
        cellBox +
        '" overflow="hidden">' +
        extract(layerId) +
        '</svg>'
    );
    return frame(width, height, [0, 0, width, height], cells.join(''));
  };
}

function particleShader(blend: string) {
  return [
    'shader_type spatial;',
    'render_mode shading_model_particle_unlit, ' + blend + ', depth_draw_never, cull_disabled;',
    '',
    'uniform sampler2D main_tex : source_color;',
    'uniform vec2 uv_scroll = vec2(0.0);',
    '',
    'void fragment() {',
    '    vec4 color = texture(main_tex, UV + uv_scroll * TIME) * COLOR;',
    '    ALBEDO = color.rgb;',
    '    ALPHA = color.a;',
    '}',
    '',
  ].join('\n');
}

function resourcePath(projectPath: string) {
  return projectPath.slice('assets/'.length);
}

interface StagedResource {
  stagePath: string;
  finalPath: string;
}

async function generateMeta(root: string, files: StagedResource[]) {
  try {
    const destinations = new Map(
      files.flatMap(({ stagePath, finalPath }) => [
        [stagePath, finalPath],
        [stagePath + '.meta', finalPath + '.meta'],
      ])
    );
    const results: unknown[] = [];
    let generatorCommit: unknown;
    for (let i = 0; i < files.length; i += 100) {
      const batch = files.slice(i, i + 100);
      const output: Record<string, unknown> = await generateResourceMeta({
        target_dir: root,
        paths: batch.map(({ stagePath }) => stagePath),
      });
      if (!output.success) throw new Error(String(output.error ?? 'UrhoX 生成器未完成。'));
      generatorCommit = output.generatorCommit;
      if (Array.isArray(output.results)) {
        results.push(
          ...output.results.map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([key, value]) => [
                key,
                typeof value === 'string' ? (destinations.get(value) ?? value) : value,
              ])
            )
          )
        );
      }
    }
    return { success: true, results, generatorCommit };
  } catch (error) {
    throw new SvgStoreError(
      error instanceof Error ? error.message : String(error),
      400,
      'RESOURCE_META_FAILED'
    );
  }
}

function writeStaged(root: string, file: string, data: string | Buffer) {
  const parts = file.split('/');
  const name = parts.pop()!;
  const dest = path.join(directory(root, parts, true), name);
  if (regularFile(dest)) fs.unlinkSync(dest);
  fs.writeFileSync(dest, data, { flag: 'wx' });
}

function pathInside(dir: string, file: string) {
  const prefix = dir + '/';
  return process.platform === 'win32'
    ? file.toLowerCase().startsWith(prefix.toLowerCase())
    : file.startsWith(prefix);
}

function removeDirectory(root: string, relative: string) {
  const safe = directory(root, assetParts(relative));
  fs.rmSync(safe, { recursive: true, force: true });
}

export async function exportUrhoXParticlePackage(
  svg: string,
  spec: SvgAssetSpec | undefined,
  options: UrhoXParticleExportOptions & { projectRoot: string; skipProjectLock?: boolean }
): Promise<UrhoXParticleExportResult> {
  const effective = spec?.particle;
  if (!effective) {
    throw new SvgStoreError('画板没有显式的 spec.particle 配置。', 400, 'NO_PARTICLE_SPEC');
  }
  if (!path.isAbsolute(options.projectRoot) || !stat(options.projectRoot)?.isDirectory()) unsafe();
  const root = fs.realpathSync(options.projectRoot);
  const parts = assetParts(options.targetDir);
  const targetDir = parts.join('/');
  const shaderParts = assetParts(
    options.shaderDir === undefined ? DEFAULT_SHADER_DIR : options.shaderDir
  );
  const shaderDir = shaderParts.join('/');
  const overwrite = options.overwrite === true;
  if (
    [options.overwrite, options.writeMeta, options.includeShaders].some(
      (value) => value !== undefined && typeof value !== 'boolean'
    )
  ) {
    throw new SvgStoreError(
      'overwrite、writeMeta 和 includeShaders 必须是布尔值。',
      400,
      'INVALID_ARGS'
    );
  }
  checkTarget(root, parts, overwrite);
  if (options.includeShaders !== false) directory(root, shaderParts);

  const ids = options.effectIds;
  if (
    ids !== undefined &&
    (!Array.isArray(ids) ||
      !ids.length ||
      ids.length > PARTICLE_LIMITS.maxEffects ||
      ids.some((id) => typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) ||
      new Set(ids).size !== ids.length)
  ) {
    throw new SvgStoreError('effectIds 须为不重复的粒子 ID。', 400, 'INVALID_ARGS');
  }
  const selected =
    ids?.map((id) => {
      const effect = effective.effects.find((item) => item.id === id);
      if (!effect) throw new SvgStoreError('找不到粒子 ' + id + '。', 404, 'EFFECT_NOT_FOUND');
      return effect;
    }) ?? effective.effects;
  for (const { xml } of selected) parseCascadeEffectXml(xml);
  const particle = validateSvgParticleSpec({
    ...effective,
    defaultEffectId: undefined,
    effects: selected,
  });

  const usedPaths = new Set<string>();
  const outputPath = (relative: string) => {
    const file = assetParts(targetDir + '/' + relative).join('/');
    if (usedPaths.has(file.toLowerCase())) {
      throw new SvgStoreError('粒子交付文件名重复：' + relative, 400, 'INVALID_PARTICLE_OUTPUT');
    }
    usedPaths.add(file.toLowerCase());
    return file;
  };
  const materials = new Map(
    particle.textures.map((binding) => {
      const stem = binding.material.replace(/\.material$/i, '');
      return [
        binding,
        {
          material: binding.material,
          path: outputPath('materials/' + stem + '.material'),
          texturePath: outputPath('textures/' + stem + '.png'),
        },
      ];
    })
  );
  const effects = particle.effects.map((effect) => {
    const fileName = effect.fileName ?? effect.id + '.effect';
    const xml = rewriteCascadeEffectMaterialPaths(effect.xml, (reference) => {
      const binding = findParticleTextureBinding(particle.textures, reference);
      if (!binding)
        throw new SvgStoreError(
          '粒子 ' + effect.id + ' 缺少材质 ' + reference + ' 的贴图源绑定。',
          400,
          'MISSING_PARTICLE_TEXTURE'
        );
      return resourcePath(materials.get(binding)!.path);
    });
    return { id: effect.id, fileName, path: outputPath(fileName), xml };
  });

  const buildTexture = textureSource(svg);
  const release = options.skipProjectLock
    ? async () => {}
    : await claimRecoveryMutex(
        path.join(root, '.maker', 'svg-sprite-export.lock'),
        () => new SvgStoreError('该项目正在交付画板资源。', 409, 'ARTBOARD_BUSY')
      );
  let stage: string | undefined;
  let shaderStage: string | undefined;
  try {
    const parent = parts.slice(0, -1);
    const target = path.join(root, ...parts);
    const prior = checkTarget(root, parts, overwrite);
    const baseline = prior && stat(target);
    directory(root, parent, true);
    const stageDir = [...parent, 'maker-particle-stage-' + randomUUID()].join('/');
    fs.mkdirSync(path.join(root, stageDir), { mode: 0o700 });
    stage = stageDir;
    const original = prior ? inventory(target, path.join(root, stage)) : [];
    const outputs: StagedResource[] = [];
    const shaderOutputs: string[] = [];
    let bytes = 0;
    const write = (stagePath: string, finalPath: string, data: string | Buffer) => {
      bytes += Buffer.byteLength(data);
      if (bytes > MAX_BYTES)
        throw new SvgStoreError('粒子交付文件体积超限。', 413, 'STORAGE_LIMIT');
      writeStaged(root, stagePath, data);
      outputs.push({ stagePath, finalPath });
    };
    const stageResource = (file: string) => stageDir + file.slice(targetDir.length);

    for (const [binding, material] of materials) {
      const texture = buildTexture(binding.source);
      const [png] = await withTransparentSvgFrames(
        texture.svg,
        undefined,
        texture.width,
        texture.height,
        (render) => render([0])
      );
      write(stageResource(material.texturePath), material.texturePath, png);
      const shader =
        binding.shader ??
        resourcePath(shaderDir + '/' + shaders[binding.blend === 'add' ? 1 : 0].name);
      const parameter = binding.uvScroll
        ? '<surfaceparameter name="uv_scroll" value="' + binding.uvScroll.join(' ') + '" />'
        : '';
      write(
        stageResource(material.path),
        material.path,
        '<material>\n' +
          '    <surfaceshader name="' +
          xmlAttr(shader) +
          '" />\n' +
          '    <surfacetexture name="main_tex" texture="' +
          xmlAttr(resourcePath(material.texturePath)) +
          '" />\n' +
          (parameter ? '    ' + parameter + '\n' : '') +
          '</material>\n'
      );
    }
    for (const { path: file, xml } of effects) write(stageResource(file), file, xml);

    const externalShaders: Array<StagedResource & { preservedMeta: boolean }> = [];
    if (options.includeShaders !== false) {
      directory(root, shaderParts);
      for (const { name, blend } of shaders) {
        const file = shaderDir + '/' + name;
        if (regularFile(path.join(root, file))) continue;
        if (pathInside(targetDir, file)) {
          write(stageResource(file), file, particleShader(blend));
        } else {
          if (!shaderStage) {
            const dir = 'assets/maker-particle-shaders-' + randomUUID();
            fs.mkdirSync(path.join(directory(root, ['assets']), path.basename(dir)), {
              mode: 0o700,
            });
            shaderStage = dir;
          }
          const stagePath = shaderStage + '/' + name;
          const priorMeta = path.join(root, file + '.meta');
          const preservedMeta = options.writeMeta !== false && Boolean(regularFile(priorMeta));
          write(stagePath, file, particleShader(blend));
          if (preservedMeta)
            fs.copyFileSync(
              priorMeta,
              path.join(root, stagePath + '.meta'),
              fs.constants.COPYFILE_EXCL
            );
          externalShaders.push({ stagePath, finalPath: file, preservedMeta });
        }
        shaderOutputs.push(file);
      }
    }
    const meta = options.writeMeta !== false ? await generateMeta(root, outputs) : null;
    const stillExists = checkTarget(root, parts, overwrite);
    const current = stillExists && stat(target);
    if (
      prior !== stillExists ||
      (baseline &&
        current &&
        (baseline.dev !== current.dev ||
          baseline.ino !== current.ino ||
          baseline.mtimeMs !== current.mtimeMs ||
          JSON.stringify(original) !== JSON.stringify(inventory(target))))
    )
      throw new SvgStoreError('交付期间目标目录已变化，请重新确认覆盖。', 409, 'TARGET_CHANGED');

    const backup = prior
      ? [...parent, 'maker-particle-backup-' + randomUUID()].join('/')
      : undefined;
    const linked: Array<{ source: string; dest: string }> = [];
    let moved = false;
    try {
      const link = (source: string, dest: string) => {
        // An exclusive, atomic link protects an existing shader even if it appeared while rendering.
        fs.linkSync(source, dest);
        linked.push({ source, dest });
      };
      if (shaderStage) {
        directory(root, assetParts(shaderStage));
        directory(root, shaderParts, true);
      }
      for (const { stagePath, finalPath, preservedMeta } of externalShaders) {
        const source = path.join(root, stagePath);
        const dest = path.join(root, finalPath);
        link(source, dest);
        if (options.writeMeta !== false && !preservedMeta && regularFile(source + '.meta')) {
          link(source + '.meta', dest + '.meta');
        }
      }
      if (backup) {
        fs.renameSync(target, path.join(root, backup));
        moved = true;
      }
      fs.renameSync(directory(root, assetParts(stage)), target);
      stage = undefined;
    } catch (error) {
      const retained: string[] = [];
      if (backup && moved) {
        try {
          fs.renameSync(path.join(root, backup), target);
        } catch {
          retained.push(backup);
        }
      }
      for (const { source, dest } of linked.reverse()) {
        try {
          directory(root, path.relative(root, path.dirname(dest)).split(path.sep));
          const original = stat(source);
          const current = stat(dest);
          if (original && current?.dev === original.dev && current.ino === original.ino)
            fs.unlinkSync(dest);
        } catch {
          retained.push(path.relative(root, dest).split(path.sep).join('/'));
        }
      }
      if (retained.length)
        throw new SvgStoreError(
          '粒子交付失败，部分文件需要恢复。',
          500,
          'PARTICLE_EXPORT_RECOVERY_REQUIRED',
          { retained }
        );
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new SvgStoreError('交付期间目标文件已变化，请重新确认。', 409, 'TARGET_CHANGED');
      }
      throw error;
    }
    let retainedBackup: string | undefined;
    if (backup) {
      try {
        removeDirectory(root, backup);
      } catch {
        retainedBackup = backup;
      }
    }
    return {
      targetDir,
      files: outputs.map(({ finalPath }) => finalPath),
      effects: effects.map(({ id, fileName, path }) => ({ id, fileName, path })),
      materials: [...materials.values()],
      shaders: shaderOutputs,
      meta,
      ...(retainedBackup ? { retainedBackup } : {}),
    };
  } finally {
    try {
      if (stage) removeDirectory(root, stage);
    } finally {
      try {
        if (shaderStage) removeDirectory(root, shaderStage);
      } finally {
        await release();
      }
    }
  }
}

export async function exportArtboardParticlePackage(
  store: SvgCanvasFiles,
  canvasId: string,
  nodeId: string,
  options: UrhoXParticleExportOptions & { expectedRevision?: number }
) {
  const projectRoot = store.projectRoot;
  if (!projectRoot)
    throw new SvgStoreError('当前画布需要绑定项目才能交付粒子。', 400, 'NO_PROJECT');
  const { node, content, document } = await store.inspectNodeSnapshot(canvasId, nodeId);
  const { expectedRevision } = options;
  if (
    expectedRevision !== undefined &&
    (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
  ) {
    throw new SvgStoreError('expectedRevision 必须为正整数。', 400, 'INVALID_ARGS');
  }
  if (expectedRevision !== undefined && document.revision !== expectedRevision) {
    throw new SvgStoreError('画布版本已变化，请刷新后再交付。', 409, 'REVISION_CONFLICT', {
      canvasId: document.id,
      revision: document.revision,
      expectedRevision,
    });
  }
  if (node.generationPending) throw new SvgStoreError('请先完成画板生成。', 409, 'ARTBOARD_BUSY');
  return exportUrhoXParticlePackage(content.toString('utf8'), node.spec, {
    ...options,
    projectRoot,
  });
}
