// Side-effect-free UI assembly implementation shared by the Skill CLI and the Maker console.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import {
  assemble as assembleCore,
  layoutFromBbox as layoutFromBboxCore,
} from './assemble-ui-core.mjs';

export { labelFontSize } from './assemble-ui-core.mjs';

export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const layoutDigest = (layout) => digest(JSON.stringify(layout));
export function readAsset(project, relative) {
  assert(
    typeof relative === 'string' &&
      relative.startsWith('assets/') &&
      !relative.includes(String.fromCharCode(92)),
    'Expected assets/ path'
  );
  assert(
    !relative.split('/').some((part) => part === '..' || part === '.' || !part),
    'Unsafe asset path'
  );
  const root = fs.realpathSync(project),
    file = fs.realpathSync(path.join(root, relative));
  const rel = path.relative(root, file);
  assert(rel && !rel.startsWith('..') && !path.isAbsolute(rel), 'Asset escapes project');
  return fs.readFileSync(file);
}

function verifyImage(project, item) {
  const bytes = readAsset(project, item.path);
  assert.equal(digest(bytes), item.sha256, 'Image changed: ' + item.path);
  const png = PNG.sync.read(bytes);
  assert.equal(png.width, item.width, 'Image width changed: ' + item.path);
  assert.equal(png.height, item.height, 'Image height changed: ' + item.path);
}

function runWithDigest(steps, hash) {
  let step = steps.next();
  while (!step.done) step = steps.next(hash(step.value));
  return step.value;
}

export function assemble(layout, correction = null) {
  return runWithDigest(assembleCore(assert, layout, correction), digest);
}

export function layoutFromBbox(input) {
  return runWithDigest(layoutFromBboxCore(assert, input), digest);
}

/** CLI-compatible entry: read the layout (and optional corrections) from files. */
export function run(project, layoutFile, outputDirectory, correctionFile) {
  return assembleUiInput(
    project,
    JSON.parse(fs.readFileSync(layoutFile, 'utf8')),
    outputDirectory,
    correctionFile ? JSON.parse(fs.readFileSync(correctionFile, 'utf8')) : null
  );
}

/**
 * Assemble one layout or Bbox input into a new output directory and return the summary.
 * The input object is not reused by callers; asset entries may be rewritten for crops.
 */
export function assembleUiInput(project, input, outputDirectory, correction = null) {
  const screen = input.screen ||
    input.bbox?.screen || {
      name: '未命名界面',
      key: 'ui_' + digest(input.bbox?.design.sha256 || input.design.sha256).slice(0, 8),
    };
  assert(
    typeof screen.name === 'string' &&
      screen.name.trim() &&
      screen.name.trim().length <= 80 &&
      typeof screen.key === 'string' &&
      screen.key.length <= 64 &&
      /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(screen.key) &&
      !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(screen.key),
    'Invalid UI screen name: use a display name and a lowercase snake_case key'
  );
  const uiFileName = screen.key + '.ui.json';
  const referenceFileName = screen.key + '.reference.png';
  const cropped = [];
  if (input.bbox) {
    for (const asset of input.assets || []) {
      verifyImage(project, asset);
      if (!asset.contentRect) continue;
      const box = asset.contentRect;
      assert(
        Array.isArray(box) &&
          box.length === 4 &&
          box.every(Number.isInteger) &&
          box[0] >= 0 &&
          box[1] >= 0 &&
          box[2] > 0 &&
          box[3] > 0 &&
          box[0] + box[2] <= asset.width &&
          box[1] + box[3] <= asset.height,
        'Invalid content rect: ' + asset.id
      );
      if (box[0] === 0 && box[1] === 0 && box[2] === asset.width && box[3] === asset.height)
        continue;
      assert(/^[A-Za-z][A-Za-z0-9_-]*$/.test(asset.id), 'Invalid crop asset ID');
      const relative = path
        .relative(
          fs.realpathSync(project),
          path.join(
            fs.realpathSync(path.dirname(path.resolve(outputDirectory))),
            path.basename(outputDirectory),
            'images',
            asset.id + '.png'
          )
        )
        .split(path.sep)
        .join('/');
      assert(
        relative.startsWith('assets/') && !relative.split('/').includes('..'),
        'Cropped UI output must be inside project assets/'
      );
      const source = PNG.sync.read(readAsset(project, asset.path));
      const target = new PNG({ width: box[2], height: box[3] });
      PNG.bitblt(source, target, ...box, 0, 0);
      const bytes = PNG.sync.write(target);
      cropped.push({ relative, bytes });
      asset.sourceContentRect = [...box];
      asset.sourcePath = asset.path;
      Object.assign(asset, {
        path: relative,
        width: box[2],
        height: box[3],
        sha256: digest(bytes),
      });
      delete asset.contentRect;
    }
  }
  const layout = input.bbox ? layoutFromBbox(input) : input;
  if (input.bbox) verifyImage(project, input.bbox.cutSource);
  const result = assemble(layout, correction);
  result.ui.name = screen.name.trim();
  result.report.screen = { name: screen.name.trim(), key: screen.key };
  for (const item of [layout.design, ...layout.assets])
    if (!cropped.some((crop) => crop.relative === item.path)) verifyImage(project, item);
  // A new output directory prevents overwriting UI files edited by the user.
  fs.mkdirSync(outputDirectory);
  if (cropped.length) fs.mkdirSync(path.join(outputDirectory, 'images'));
  for (const crop of cropped)
    fs.writeFileSync(path.join(project, crop.relative), crop.bytes, { flag: 'wx' });
  for (const [name, value] of [
    [uiFileName, result.ui],
    ['assembly-map.json', result.report],
    ...(input.bbox ? [['layout.json', layout]] : []),
  ]) {
    fs.writeFileSync(path.join(outputDirectory, name), JSON.stringify(value, null, 2), {
      flag: 'wx',
    });
  }
  fs.copyFileSync(
    path.join(fs.realpathSync(project), layout.design.path),
    path.join(outputDirectory, referenceFileName),
    fs.constants.COPYFILE_EXCL
  );
  return {
    outputDirectory,
    screen: result.report.screen,
    uiFileName,
    referenceFileName,
    elements: layout.elements.length,
    reserveAssets: result.report.reserveAssets.length,
    visualReview: correction ? 'recorded-agent-review' : 'pending',
  };
}
