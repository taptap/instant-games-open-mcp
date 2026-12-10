import {
  assemble as assembleCore,
  layoutFromBbox as layoutFromBboxCore,
} from '../../../skills/maker-ui-workflow/scripts/assemble-ui-core.mjs';
import checker from '../../../skills/lua-ui-to-json/scripts/ui-json-check.cjs';

function assert(condition, message = 'UI assembly assertion failed') {
  if (!condition) throw new Error(message);
}

assert.equal = (actual, expected, message) => assert(Object.is(actual, expected), message);
// The core only compares layout rectangles.
assert.deepEqual = (actual, expected, message) => {
  assert(
    Array.isArray(actual) && Array.isArray(expected) && actual.length === expected.length,
    message
  );
  for (let index = 0; index < expected.length; index++) {
    assert.equal(actual[index], expected[index], message);
  }
};

async function digest(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function runWithDigest(steps, hash) {
  let step = steps.next();
  while (!step.done) step = steps.next(await hash(step.value));
  return step.value;
}

function assertPreparedAssets(assets) {
  if (!Array.isArray(assets)) return; // The core validates the asset list.
  for (const asset of assets) {
    const box = asset?.contentRect;
    if (box === undefined) continue;
    assert(
      Array.isArray(box) &&
        box.length === 4 &&
        box[0] === 0 &&
        box[1] === 0 &&
        box[2] === asset.width &&
        box[3] === asset.height,
      'Crop the asset and update its path, dimensions and SHA-256 before browser assembly: ' +
        asset.id
    );
  }
}

export async function assemble(layout, correction = null) {
  assertPreparedAssets(layout?.assets);
  return runWithDigest(assembleCore(assert, layout, correction), digest);
}

export async function layoutFromBbox(input) {
  assertPreparedAssets(input?.assets);
  return runWithDigest(layoutFromBboxCore(assert, input), digest);
}

export const { checkDocument } = checker;
