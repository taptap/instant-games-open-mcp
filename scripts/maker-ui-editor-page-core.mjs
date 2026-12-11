// Maker UI editor single-page composition, shared by the console build script and the
// standalone @taptap/maker-ui-editor package build.
//
// Two phases:
//   precompilePageParts() reads src/maker/uiEditor/web/ and returns static fragments.
//   composePageHtml() splices the host-provided theme and host script into those fragments.
//
// The committed UI editor web assets stay where they are; this module only reads them.
import { build, transform } from 'esbuild';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAKER_UI_EDITOR_BROWSER_TARGET = 'chrome74';
const repo = fileURLToPath(new URL('../', import.meta.url));
const web = path.join(repo, 'src/maker/uiEditor/web/');

/** Markers keep the two host-provided slots addressable after precompilation. */
export const THEME_STYLES_MARKER = '__MAKER_UI_EDITOR_THEME_STYLES__';
export const THEME_SCRIPT_MARKER = '__MAKER_UI_EDITOR_THEME_SCRIPT__';
export const HOST_SCRIPT_MARKER = '__MAKER_UI_EDITOR_HOST_SCRIPT__';

/** Script order is owned by bootstrap.js so the console and this page load the same set. */
async function editorScripts() {
  const bootstrap = await readFile(path.join(web, 'src/bootstrap.js'), 'utf8');
  const list = /for \(const name of \[([\s\S]*?)\]\)/.exec(bootstrap);
  if (!list) throw new Error('UI editor bootstrap.js script list not found.');
  const names = [...list[1].matchAll(/"([a-z-]+)"/g)].map((match) => match[1]);
  if (!names.length || names.join(',') !== list[1].replace(/[\s"]/g, '').replace(/,$/, ''))
    throw new Error('UI editor bootstrap.js script list has an unexpected format.');
  return names;
}

function replaceOnce(html, search, replacement) {
  const parts = html.split(search);
  if (parts.length !== 2) throw new Error('UI editor index.html changed: ' + search);
  return parts[0] + replacement + parts[1];
}

function inline(tag, code) {
  if (new RegExp('</' + tag, 'i').test(code))
    throw new Error('Inline UI editor ' + tag + ' contains a closing ' + tag + ' tag.');
  return '<' + tag + '>' + code + '</' + tag + '>';
}

/**
 * Build the static page fragments, with markers left in the two host slots.
 *
 * Returns the HTML split on the markers, so composing never re-reads the web assets.
 */
export async function precompilePageParts() {
  const target = MAKER_UI_EDITOR_BROWSER_TARGET;
  const tooltip = await build({
    entryPoints: [path.join(repo, 'packages/maker-canvas/src/browser/webTooltip.ts')],
    bundle: true,
    format: 'iife',
    globalName: 'UrhoxWebTooltip',
    target,
    write: false,
    legalComments: 'none',
  });
  const wheel = await build({
    entryPoints: [path.join(repo, 'packages/maker-canvas/src/browser/wheel.ts')],
    bundle: true,
    format: 'iife',
    globalName: 'UrhoxCanvasWheel',
    target,
    write: false,
    legalComments: 'none',
  });
  const yoga = await build({
    stdin: {
      contents:
        'import { loadYoga } from "./vendor/yoga-layout/dist/src/load.js";\n' +
        'window.__makerUiEditorLoadYoga = loadYoga;\n',
      resolveDir: web,
      loader: 'js',
    },
    bundle: true,
    format: 'iife',
    target,
    write: false,
    legalComments: 'none',
    // The embedded base64 WASM never resolves files relative to import.meta.url.
    logOverride: { 'empty-import-meta': 'silent' },
  });
  const read = async (name) =>
    (await readFile(path.join(web, name), 'utf8')).replace(/\r\n/g, '\n');
  // Each file runs in its own strict scope, matching how bootstrap.js imports them as modules.
  const scope = (source) => '(function () {\n"use strict";\n' + source + '\n})();\n';
  const sources = [scope(await read('skills/lua-ui-to-json/scripts/ui-json-check.js'))];
  for (const name of await editorScripts()) sources.push(scope(await read('src/' + name + '.js')));
  const main = (
    await transform(
      '(async function () {\n' +
        'if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function () { while (this.firstChild) this.removeChild(this.firstChild); for (var i = 0; i < arguments.length; i++) this.appendChild(arguments[i]); };\n' +
        'if (window.CanvasRenderingContext2D && !CanvasRenderingContext2D.prototype.roundRect) CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) { var a = Array.isArray(r) ? r : [r]; if (a.length === 1) a = [a[0], a[0], a[0], a[0]]; if (a.length === 2) a = [a[0], a[1], a[0], a[1]]; if (a.length === 3) a = [a[0], a[1], a[2], a[1]]; var limit = Math.min(Math.abs(w) / 2, Math.abs(h) / 2); a = a.slice(0, 4).map(function (v) { return Math.min(limit, Math.max(0, Number(v) || 0)); }); this.moveTo(x + a[0], y); this.arcTo(x + w, y, x + w, y + h, a[1]); this.arcTo(x + w, y + h, x, y + h, a[2]); this.arcTo(x, y + h, x, y, a[3]); this.arcTo(x, y, x + w, y, a[0]); this.closePath(); return this; };\n' +
        'try {\n' +
        'window.UrhoxYogaEngine = await window.__makerUiEditorLoadYoga();\n' +
        sources.join('') +
        '} catch (error) {\n' +
        'console.error(error);\n' +
        'document.getElementById("sessionStatus").textContent = "编辑器加载失败，请刷新重试。";\n' +
        '["canvasRefreshBtn", "treeRefreshBtn", "saveBtn", "checkUiBtn"].forEach(function (id) {\n' +
        '  var button = document.getElementById(id);\n' +
        '  if (button) button.disabled = true;\n' +
        '});\n' +
        '}\n})();\n',
      { loader: 'js', target, charset: 'utf8', legalComments: 'none' }
    )
  ).code;
  let html = await read('index.html');
  html = replaceOnce(
    html,
    '<script src="/console-theme.js"></script>\n  <link rel="stylesheet" href="/console-theme.css" />\n  <link rel="stylesheet" href="src/style.css" />',
    inline('style', THEME_STYLES_MARKER) + inline('style', await read('src/style.css'))
  );
  html = replaceOnce(
    html,
    /<script type="module" src="src\/bootstrap\.js[^"]*"><\/script>/.exec(html)?.[0] ??
      '<script type="module" src="src/bootstrap.js',
    [
      THEME_SCRIPT_MARKER,
      tooltip.outputFiles[0].text,
      wheel.outputFiles[0].text,
      HOST_SCRIPT_MARKER,
      yoga.outputFiles[0].text,
      main,
    ]
      .map((code) => inline('script', code))
      .join('\n')
  );
  const parts = html.split(
    new RegExp(`(${THEME_STYLES_MARKER}|${THEME_SCRIPT_MARKER}|${HOST_SCRIPT_MARKER})`)
  );
  if (parts.length !== 7)
    throw new Error('UI editor page markers did not survive precompilation: ' + parts.length);
  return parts;
}

/**
 * Compose the final single-page HTML from precompiled fragments.
 *
 * `parts` is the 7-element output of `precompilePageParts()`.
 */
export function composePageHtml({ parts, hostScript, themeStyles, themeScript = '' }) {
  if (typeof hostScript !== 'string' || typeof themeStyles !== 'string')
    throw new Error('hostScript and themeStyles are required.');
  const [beforeStyles, markerStyles, betweenStyles, markerTheme, middle, markerHost, after] = parts;
  if (markerStyles !== THEME_STYLES_MARKER || markerTheme !== THEME_SCRIPT_MARKER)
    throw new Error('UI editor page fragments are corrupted.');
  if (markerHost !== HOST_SCRIPT_MARKER) throw new Error('UI editor host slot is missing.');
  return beforeStyles + themeStyles + betweenStyles + themeScript + middle + hostScript + after;
}

/** Convenience for build scripts: precompile once, then compose per host. */
export async function buildUiEditorPageHtml({ hostScript, themeStyles, themeScript = '' }) {
  const parts = await precompilePageParts();
  return composePageHtml({ parts, hostScript, themeStyles, themeScript });
}
