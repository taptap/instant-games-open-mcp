import { build, transform } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const packageRoot = path.join(root, 'packages/maker-canvas');
// A stale dist must never mask a failed or partial build.
rmSync(path.join(packageRoot, 'dist'), { recursive: true, force: true });
// Oldest WebView the Web host supports; also applied to the assembled inline page script.
export const MAKER_CANVAS_BROWSER_TARGET = 'chrome74';
const HOST_SLOT = '__MAKER_CANVAS_HOST_SLOT__();';
const THEME_SLOT = '__MAKER_CANVAS_THEME_SLOT__();';
const pageModule = path.join(root, 'packages/maker-canvas/src/browser/page.ts');
execFileSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '-p', 'packages/maker-canvas/tsconfig.build.json'],
  { cwd: root, stdio: 'inherit' }
);

function modelPreviewInlinePlugin(previewInline) {
  return {
    name: 'maker-canvas-inline-model-preview',
    setup(context) {
      context.onLoad({ filter: /modelPreviewPage\.ts$/ }, async (args) => {
        const source = await readFile(args.path, 'utf8');
        return {
          contents: source.replace(
            /declare const __MAKER_MODEL_PREVIEW_SCRIPT__: string;/,
            () => `const __MAKER_MODEL_PREVIEW_SCRIPT__: string = ${previewInline};`
          ),
          loader: 'ts',
          resolveDir: path.dirname(args.path),
        };
      });
    },
  };
}

function bundle(plugins = []) {
  return build({
    absWorkingDir: root,
    entryPoints: [
      'packages/maker-canvas/src/browser.ts',
      'packages/maker-canvas/src/domain.ts',
      'packages/maker-canvas/src/contracts.ts',
      'packages/maker-canvas/src/contracts-platform.ts',
      'packages/maker-canvas/src/presets.ts',
      // Entry keys pin the public file names; the sources use camelCase.
      { in: 'packages/maker-canvas/src/modelPreview.ts', out: 'model-preview' },
      { in: 'packages/maker-canvas/src/templateCover.ts', out: 'template-cover' },
    ],
    outdir: 'packages/maker-canvas/dist',
    outExtension: { '.js': '.mjs' },
    bundle: true,
    splitting: true,
    platform: 'browser',
    format: 'esm',
    target: MAKER_CANVAS_BROWSER_TARGET,
    // The existing page serializes functions; their names are part of its assembly contract.
    keepNames: true,
    minify: false,
    plugins,
  });
}
// The 3D preview page ships its browser script inline so the built module needs no extra file.
const previewScript = await build({
  absWorkingDir: root,
  entryPoints: ['packages/maker-canvas/src/modelPreview/modelPreviewClient.ts'],
  bundle: true,
  platform: 'browser',
  target: MAKER_CANVAS_BROWSER_TARGET,
  format: 'iife',
  write: false,
  minify: true,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const previewInline = JSON.stringify(previewScript.outputFiles[0].text);

const inlinePreview = modelPreviewInlinePlugin(previewInline);
await bundle([inlinePreview]);
// The page is assembled from source strings esbuild never sees; lower the finished script instead.
const { getCanvasPageHtml } = await import(
  pathToFileURL(path.join(root, 'packages/maker-canvas/dist/browser.mjs')).href +
    '?page=' +
    Date.now()
);
const page = getCanvasPageHtml({ platform: 'web', hostScript: HOST_SLOT, themeScript: THEME_SLOT });
// Convert the page's inert boundaries to the same lowering-safe slots as host/theme.
const splitStart = '__MAKER_CANVAS_SPLIT_START__();';
const splitEnd = '__MAKER_CANVAS_SPLIT_END__();';
const pieces = page
  .replace('/*__CANVAS_SPLIT_START__*/', splitStart)
  .replace('/*__CANVAS_SPLIT_END__*/', splitEnd)
  .split(/(<script>[\s\S]*?<\/script[^>]*>)/i);
for (let index = 1; index < pieces.length; index += 2) {
  const source = pieces[index].replace(/^<script>/i, '').replace(/<\/script[^>]*>$/i, '');
  const { code } = await transform(source, {
    loader: 'js',
    target: MAKER_CANVAS_BROWSER_TARGET,
    charset: 'utf8',
    legalComments: 'none',
  });
  if (/<\/script/i.test(code))
    throw new Error('Lowered canvas script contains a closing script tag.');
  pieces[index] = '<script>' + code + '</script>';
}
const lowered = pieces.join('');
const [beforeTheme, afterTheme, ...extraTheme] = lowered.split(THEME_SLOT);
const [beforeHost, afterHost, ...extraHost] = (afterTheme || '').split(HOST_SLOT);
if (extraTheme.length || extraHost.length || afterTheme === undefined || afterHost === undefined)
  throw new Error('Canvas page host slots did not survive lowering.');
// Keep the lowered Web-only block separate without bundling two copies of the page.
const [prefix, rest, ...extraStart] = afterHost.split(splitStart);
const [studio, suffix, ...extraEnd] = (rest || '').split(splitEnd);
if (extraStart.length || extraEnd.length || !studio || suffix === undefined)
  throw new Error('Canvas UI split boundaries did not survive lowering.');
const precompiled = JSON.stringify([beforeTheme, beforeHost, prefix, studio, suffix]);
// Rebuild so dist serves the lowered page; source imports (local console) stay unchanged.
await bundle([
  inlinePreview,
  {
    name: 'maker-canvas-lowered-page',
    setup(context) {
      context.onResolve({ filter: /\/browser\/page\.js$/ }, (args) =>
        args.importer.endsWith(path.join('src', 'browser.ts'))
          ? { path: 'lowered-page', namespace: 'maker-canvas-page' }
          : undefined
      );
      context.onLoad({ filter: /.*/, namespace: 'maker-canvas-page' }, () => ({
        resolveDir: path.dirname(pageModule),
        loader: 'ts',
        contents: [
          `export { CANVAS_PAGE_MARKER } from ${JSON.stringify(pageModule)};`,
          `export type { CanvasPageIntegration } from ${JSON.stringify(pageModule)};`,
          `import type { CanvasPageIntegration } from ${JSON.stringify(pageModule)};`,
          `const parts: string[] = ${precompiled};`,
          'export function getCanvasPageHtml(integration: CanvasPageIntegration): string {',
          '  return parts[0] + (integration.themeScript || "") + parts[1] + integration.hostScript + parts[2] + (integration.platform === "local" ? "" : parts[3]) + parts[4];',
          '}',
        ].join('\n'),
      }));
    },
  },
]);
