#!/usr/bin/env node

/**
 * Bundle TapTap Maker entry into a standalone file.
 *
 * Output: dist/maker.js
 * Usage:
 *   node dist/maker.js
 */

import * as esbuild from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { checkDemoResources } from './maker-demo-resource-check.mjs';
import motionAssets from './maker-ui-motion-assets.cjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const projectRoot = join(__dirname, '..');

function editorAssets(relative = '') {
  const root = join(projectRoot, 'src/maker/uiEditor/web');
  return Object.fromEntries(
    readdirSync(join(root, relative), { withFileTypes: true }).flatMap((entry) => {
      const name = relative + entry.name;
      if (entry.isDirectory()) return Object.entries(editorAssets(name + '/'));
      if (!entry.isFile()) throw new Error('Editor assets must be regular files: ' + name);
      return [[name, readFileSync(join(root, name)).toString('base64')]];
    })
  );
}

console.log('🚀 Bundling TapTap Maker...');
console.log('📁 Project root:', projectRoot);

const VERSION = process.env.MAKER_PACKAGE_VERSION || 'dev';
// Only embed commit metadata when explicitly provided by release workflows so
// deterministic checked-in plugin bundles do not drift across merge commits.
const BUILD_COMMIT = (process.env.MAKER_BUILD_COMMIT || '').trim().slice(0, 12);
console.log('📦 Version:', VERSION);
if (BUILD_COMMIT) {
  console.log('🔖 Commit:', BUILD_COMMIT);
}

const outfile = process.env.MAKER_BUNDLE_OUTFILE
  ? resolve(process.env.MAKER_BUNDLE_OUTFILE)
  : join(projectRoot, 'dist', 'maker.js');
const distDir = dirname(outfile);
if (!existsSync(distDir)) {
  mkdirSync(distDir, { recursive: true });
}

try {
  checkDemoResources(projectRoot, { requireCdn: true });
  const preview = await esbuild.build({
    entryPoints: [join(projectRoot, 'packages/maker-canvas/src/modelPreview/modelPreviewClient.ts')],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    write: false,
    minify: true,
    legalComments: 'inline',
  });
  const svgEditor = await esbuild.build({
    entryPoints: [join(projectRoot, 'src/maker/svgEditor/client/index.ts')],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    write: false,
    minify: true,
    legalComments: 'none',
  });
  const svgBoardRuntime = await esbuild.build({
    entryPoints: [join(projectRoot, 'src/maker/svgEditor/boardRuntimeEntry.ts')],
    bundle: true, platform: 'browser', target: 'es2020', format: 'iife', minify: true,
    write: false, legalComments: 'none',
  });
  const svgParticleRuntime = await esbuild.build({
    entryPoints: [join(projectRoot, 'src/maker/svgEditor/particleRuntimeEntry.ts')],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    write: false,
    minify: true,
    legalComments: 'none',
  });

  await esbuild.build({
    entryPoints: [join(projectRoot, 'src/maker/index.ts')],
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'esm',
    outfile,
    plugins: [
      {
        name: 'compact-canvas-template-data',
        setup(build) {
          build.onLoad(
            {
              filter: /(?:presetData|assetPresetData|modelPresetData|templateModelData|tutorialCanvasBundle)\.json$/,
            },
            ({ path }) => {
              // Keep template JSON compact even when the surrounding bundle is not minified.
              const compact = JSON.stringify(JSON.parse(readFileSync(path, 'utf8')));
              return {
                contents: `export default JSON.parse(${JSON.stringify(compact)});`,
                loader: 'js',
              };
            }
          );
        },
      },
    ],
    external: [
      'node:*',
      'fs',
      'path',
      'http',
      'https',
      'net',
      'tls',
      'crypto',
      'stream',
      'buffer',
      'util',
      'events',
      'os',
      'url',
      'zlib',
      'querystring',
      'child_process',
      'readline',
      'tty',
      './native/index.js',
    ],
    banner: {
      js: `#!/usr/bin/env node
// TapTap Maker MCP - Standalone Bundle
// TapTap Maker MCP version: ${VERSION}${BUILD_COMMIT ? `\n// TapTap Maker MCP commit: ${BUILD_COMMIT}` : ''}
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const __MAKER_BUNDLE_URL__ = import.meta.url;
`,
    },
    define: {
      __MAKER_DEMO_BUNDLED__: 'true',
      __MAKER_UI_EDITOR_ASSETS__: JSON.stringify(editorAssets()),
      __MAKER_MODEL_PREVIEW_SCRIPT__: JSON.stringify(preview.outputFiles[0].text),
      __MAKER_SVG_BOARD_RUNTIME_SCRIPT__: JSON.stringify(svgBoardRuntime.outputFiles[0].text),
      __MAKER_SVG_PARTICLE_RUNTIME_SCRIPT__: JSON.stringify(svgParticleRuntime.outputFiles[0].text),
      __MAKER_SVG_EDITOR_SCRIPT__: JSON.stringify(svgEditor.outputFiles[0].text),
      __MAKER_UI_MOTION_ASSETS__: JSON.stringify(motionAssets(projectRoot)),
      __MAKER_VERSION__: `"${VERSION}"`,
    },
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    sourcemap: false,
    treeShaking: true,
    preserveSymlinks: true,
    logLevel: 'info',
    charset: 'utf8',
  });

  console.log('✅ Bundle created:', outfile);
  console.log('');
  console.log('📦 Usage:');
  console.log(`  node ${outfile}`);
} catch (error) {
  console.error('❌ Build failed:', error);
  process.exit(1);
}
