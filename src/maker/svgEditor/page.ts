import { consoleThemeScript, consoleThemeStyles } from '../webTheme.js';
import { buildDesignSystemCss } from '../designSystem/index.js';
import { markdownReaderScript } from '../markdownReader.js';
import { createRequire as createSvgPageRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as nodeUtil from 'node:util';
import { svgCanvasStyles } from './styles.js';
import { selectionIcons } from './selectionIcons.js';
import {
  CANVAS_BG_SWATCHES,
  DEFAULT_CANVAS_BG,
  DEFAULT_CANVAS_BG_COLORS,
  type CanvasBackgroundPreferences,
} from './canvasBackgroundPreferences.js';

declare const __MAKER_SVG_EDITOR_SCRIPT__: string | undefined;
declare const __MAKER_SVG_BOARD_RUNTIME_SCRIPT__: string | undefined;
declare const __MAKER_SVG_PARTICLE_RUNTIME_SCRIPT__: string | undefined;
let sourceClientBundle: string | undefined;

let sourceRuntimeBundle: string | undefined;
let sourceParticleRuntimeBundle: string | undefined;

function bundleSvgBrowserEntry(entry: string) {
  // Jest runs this module as CommonJS, where import.meta.url cannot be parsed.
  const { getCallSites } = nodeUtil as typeof nodeUtil & {
    getCallSites?: (count: number) => Array<{ scriptName: string }>;
  };
  const script = getCallSites?.(1)[0]?.scriptName;
  const pageFile =
    typeof __filename === 'string'
      ? __filename
      : script?.startsWith('file:')
        ? fileURLToPath(script)
        : resolve('src/maker/svgEditor/page.ts');
  const { buildSync } = createSvgPageRequire(pageFile)('esbuild') as typeof import('esbuild');
  return buildSync({
    entryPoints: [resolve(dirname(pageFile), entry)],
    bundle: true,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    minify: true,
    write: false,
    legalComments: 'none',
  }).outputFiles[0].text;
}

function getClientBundle() {
  if (typeof __MAKER_SVG_EDITOR_SCRIPT__ === 'string') return __MAKER_SVG_EDITOR_SCRIPT__;
  return (sourceClientBundle ??= bundleSvgBrowserEntry('client/index.ts'));
}

export function getSvgBoardRuntimeScript() {
  if (typeof __MAKER_SVG_BOARD_RUNTIME_SCRIPT__ === 'string')
    return __MAKER_SVG_BOARD_RUNTIME_SCRIPT__;
  return (sourceRuntimeBundle ??= bundleSvgBrowserEntry('boardRuntimeEntry.ts'));
}

export function getSvgParticleRuntimeScript() {
  if (typeof __MAKER_SVG_PARTICLE_RUNTIME_SCRIPT__ === 'string')
    return __MAKER_SVG_PARTICLE_RUNTIME_SCRIPT__;
  return (sourceParticleRuntimeBundle ??= bundleSvgBrowserEntry('particleRuntimeEntry.ts'));
}

const icons = {
  ...selectionIcons,
  vector:
    '<path d="M5 18C5 8 9 6 19 6M5 6h14"/><rect x="3" y="16" width="4" height="4" rx=".6"/><rect x="3" y="4" width="4" height="4" rx=".6"/><rect x="17" y="4" width="4" height="4" rx=".6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  select: '<path d="m5 3 14 10-7 1-3 7-4-18Z"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6a6 6 0 0 1-6 6h-2a6 6 0 0 1-4.8-2.4l-3-4a1.6 1.6 0 0 1 2.5-2l1.3 1.4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M2 14h4M10 8h4M18 16h4"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  minus: '<path d="M6 12h12"/>',
  plus: '<path d="M6 12h12M12 6v12"/>',
  filePlus:
    '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  download:
    '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  send: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
  compose:
    '<rect x="3" y="3" width="8" height="8" rx="1.8"/><rect x="13" y="13" width="8" height="8" rx="1.8"/><path d="M13 7h4a2 2 0 0 1 2 2v2M11 17H7a2 2 0 0 1-2-2v-2"/>',
  keyboard:
    '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 13h6"/>',
  frame: '<path d="M22 6H2M22 18H2M6 2v20M18 2v20"/>',
  rectangle: '<rect x="3" y="5" width="18" height="14" rx="1"/>',
  restoreWindow:
    '<rect x="4" y="8" width="12" height="12" rx="1"/><path d="M8 5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1"/>',
  text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
  note: '<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9l7-7V5a2 2 0 0 0-2-2Z"/><path d="M14 21v-7h7"/>',
  pen: '<path d="M12 19 19 12l3 3-7 7-3-3Z"/><path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5Z"/><path d="m2 2 7.586 7.586"/><circle cx="11" cy="11" r="2"/>',
  arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
  stamp:
    '<path d="M5 22h14M19.27 13.73A2.5 2.5 0 0 0 17.5 13h-11A2.5 2.5 0 0 0 4 15.5V17a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1.5c0-.66-.26-1.3-.73-1.77Z"/><path d="M14 13V8.5C14 7 15 7 15 5a3 3 0 0 0-3-3c-1.66 0-3 1-3 3s1 2 1 3.5V13"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
  pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  moveParts: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
  gamepad:
    '<rect x="2" y="6" width="20" height="12" rx="5"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/>',
  expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  map: '<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>',
};

function icon(name: keyof typeof icons, className?: string): string {
  const cls = className ? ` class="ui-icon ${className}"` : ' class="ui-icon"';
  return `<svg${cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

export function getSvgEditorPageHtml(
  background: CanvasBackgroundPreferences | null = null
): string {
  const script = [
    consoleThemeScript,
    '(() => {\n' + markdownReaderScript + '\nwindow.__makerSvgMarkdown = markdownNodes;\n})();',
    getClientBundle(),
  ]
    .join('\n')
    .replace(/<\/script/gi, '<\\/script')
    .replace(/\r\n?/g, '\n');
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>SVG 编辑器</title>
    <style>${consoleThemeStyles}${buildDesignSystemCss()}${svgCanvasStyles}</style>
  </head>
  <body>
    <main id="svg-canvas" class="canvas" tabindex="0" aria-label="SVG 画布"
      aria-describedby="canvas-help" data-tool="select" data-canvas-bg="${background?.preset ?? DEFAULT_CANVAS_BG}"${background ? ` data-saved-studio-color="${background.colors.studio}" data-saved-blueprint-color="${background.colors.blueprint}"` : ''}>
      <div class="canvas-grid" aria-hidden="true"></div>
      <div class="canvas-ruler-guides" id="canvas-ruler-guides"></div>
      <div class="canvas-ruler-corner" aria-hidden="true"></div>
      <canvas class="canvas-ruler canvas-ruler-top" id="canvas-ruler-top" aria-label="水平标尺，从这里拖出水平参考线"></canvas>
      <canvas class="canvas-ruler canvas-ruler-left" id="canvas-ruler-left" aria-label="垂直标尺，从这里拖出垂直参考线"></canvas>
      <div id="canvas-world" class="canvas-world">
        <svg id="guides-layer" class="guides-layer" aria-hidden="true"></svg>
      </div>
      <div id="marquee-box" class="marquee-box" hidden aria-hidden="true"></div>

      <div id="console-session-notice" role="status" hidden></div>
      <header class="canvas-header studio-header-bar">
        <div class="studio-header-left">
          <button type="button" id="canvas-menu-trigger" class="canvas-trigger"
            aria-haspopup="menu" aria-expanded="false" aria-controls="canvas-menu">
            ${icon('vector', 'brand-mark')}
            <span id="canvas-title-text" class="canvas-title-text">未命名画布</span>
            ${icon('chevronDown', 'chevron')}
          </button>
          <span class="separator" aria-hidden="true"></span>
          <button type="button" id="undo-btn" class="mini-icon-btn" disabled
            aria-label="撤销" data-tooltip="撤销" data-tooltip-key="⌘Z">${icon('undo')}</button>
          <button type="button" id="redo-btn" class="mini-icon-btn" disabled
            aria-label="重做" data-tooltip="重做" data-tooltip-key="⌘⇧Z">${icon('redo')}</button>
          <button type="button" id="search-jump-btn" class="mini-icon-btn"
            aria-label="快速搜索与跳转" data-tooltip="搜索跳转" data-tooltip-key="⌘K">${icon('search')}</button>
          <button type="button" id="studio-backpack-btn" class="mini-icon-btn"
            aria-label="资产预览" data-tooltip="资产预览" data-tooltip-key="Tab">
            <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
          </button>
          <button type="button" id="studio-image-gen-btn" class="mini-icon-btn"
            aria-label="AI 生图" data-tooltip="AI 生图">
            <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="14" height="14" rx="2.5"/><circle cx="7.5" cy="8.5" r="1.4"/><path d="m3.8 15.5 3.6-3.4 2.8 2.5 2.4-2.1 3.6 3.5"/><path d="M19.5 3.5v4M17.5 5.5h4"/></svg>
          </button>
          <button type="button" id="studio-video-gen-btn" class="mini-icon-btn"
            aria-label="AI 视频" data-tooltip="AI 视频（文生/图生视频 · Maker / Mivo）">
            <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="14" height="14" rx="2.5"/><path d="m17 10 4-2.5v9L17 14"/><polygon points="8.5,9.2 13.2,12 8.5,14.8" fill="currentColor" stroke="none"/></svg>
          </button>
          <span id="save-status" class="canvas-feedback-status" data-state="idle" aria-label="就绪"></span>
          <span id="sync-status" class="canvas-feedback-status" data-state="idle" aria-label="画布同步"></span>
        </div>

        <div class="studio-header-center">
          <div class="studio-mode-switch" role="radiogroup" aria-label="工作空间视图">
            <button type="button" id="studio-mode-canvas" class="studio-mode-btn" role="radio"
              aria-checked="false" aria-pressed="false"
              data-tooltip="专注无限画布（收起侧栏与时间轴）">画布</button>
            <button type="button" id="studio-mode-workbench" class="studio-mode-btn" role="radio"
              aria-checked="true" aria-pressed="true"
              data-tooltip="专业工作室（贴边检查器 + 多轨时间轴）">工作室</button>
          </div>
        </div>

        <div class="studio-header-right">
          <button type="button" id="global-motion-btn" class="header-guide-btn motion-switch"
            role="switch" aria-checked="false"
            data-tooltip="开启或暂停画布内全部画板的动画预演">全局动效</button>
          <button type="button" id="open-sdk-guide-btn" class="header-guide-btn"
            data-tooltip="技术规范、资产制作与合成联调">AI 手册</button>
          <button type="button" id="collab-agents-pill" class="header-collab-pill" hidden
            data-tooltip="点击定位正在生成的协作任务卡"></button>
          <button type="button" id="review-queue-btn" class="header-review-btn" hidden
            aria-haspopup="menu" aria-expanded="false" aria-controls="review-queue-panel"
            data-tooltip="查看画布待返修与待复审清单"></button>
          <span class="separator" aria-hidden="true"></span>
          <button type="button" id="workbench-dock-toggle" class="mini-icon-btn studio-pane-btn"
            aria-label="多轨时间轴工作台" aria-expanded="false" aria-pressed="false" aria-controls="workbench-dock"
            data-tooltip="多轨时间轴" data-tooltip-key="⇧T">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 13h18M8 16h3M14 16h4"/></svg>
          </button>
          <button type="button" id="toggle-inspector" class="mini-icon-btn studio-pane-btn inspector-toggle"
            aria-label="验收与图层面板" aria-expanded="false" aria-controls="inspector-panel"
            data-tooltip="验收与图层" data-tooltip-key="I">${icon('sliders')}</button>
        </div>

        <div id="review-queue-panel" class="chrome review-queue-panel" role="region" aria-label="画布评审清单" hidden></div>
        <div id="canvas-menu" class="chrome canvas-menu" role="menu" aria-label="画布菜单" hidden>
          <div class="menu-section-label">画布列表</div>
          <div id="canvas-menu-list" class="menu-list"></div>
          <div class="menu-divider"></div>
          <button type="button" id="new-canvas-btn" class="menu-item" role="menuitem">
            <span class="menu-item-left">${icon('plus')}<span class="menu-item-name">新建空白画布</span></span>
          </button>
          <button type="button" id="open-tutorial-canvas-btn" class="menu-item" role="menuitem">
            <span class="menu-item-left">${icon('note')}<span class="menu-item-name">打开默认教程画布</span></span>
          </button>
          <button type="button" id="copy-whole-canvas-btn" class="menu-item" role="menuitem">
            <span class="menu-item-left">${icon('copy')}<span class="menu-item-name">复制整张画布</span></span>
          </button>
          <button type="button" id="export-canvas-bundle-btn" class="menu-item" role="menuitem">
            <span class="menu-item-left">${icon('download')}<span class="menu-item-name">导出/分享画布 (.smc)</span></span>
          </button>
          <button type="button" id="import-canvas-bundle-btn" class="menu-item" role="menuitem">
            <span class="menu-item-left">${icon('upload')}<span class="menu-item-name">导入画布文件 (.smc)</span></span>
          </button>
          <div class="menu-divider"></div>
          <button type="button" id="menu-sdk-guide-btn" class="menu-item" role="menuitem">
            <span class="menu-item-left">${icon('note')}<span class="menu-item-name">iframe 验收台协议</span></span>
          </button>
          <div id="storage-footnote" class="menu-footnote">.maker/svg-canvases</div>
        </div>
      </header>

      <div id="assembly-edit-banner" class="chrome assembly-edit-banner" hidden>
        <span id="assembly-edit-label">正在编辑组合内部部件 · 直接拖拽移动、角点缩放</span>
        <button type="button" id="assembly-edit-done" class="pill-btn primary">完成</button>
      </div>

      <div id="dock-snap-preview" class="dock-snap-preview" hidden aria-hidden="true"></div>
      <section id="review-popover" class="chrome review-popover" role="dialog" aria-label="画板评审" hidden></section>
      <div id="toast" class="chrome toast" role="status" aria-live="polite" hidden></div>

      <section id="empty-state" class="empty-state" aria-labelledby="empty-title">
        <div class="empty-mark">${icon('vector')}</div>
        <h1 id="empty-title">空白画布</h1>
        <p id="canvas-help">编辑分层 SVG、验收动效，并通过 iframe 载入项目验收页面。</p>
        <div class="empty-actions">
          <button type="button" id="empty-new-svg" class="pill-btn primary">${icon('filePlus')}<span>新建 SVG</span></button>
          <button type="button" id="empty-import-svg" class="pill-btn">${icon('upload')}<span>导入 SVG</span></button>
          <button type="button" id="empty-import-bundle-btn" class="pill-btn">${icon('download')}<span>导入画布包</span></button>
          <button type="button" id="empty-tutorial-canvas-btn" class="pill-btn">${icon('note')}<span>打开默认教程画布</span></button>
          <button type="button" id="empty-sdk-guide-btn" class="pill-btn">${icon('note')}<span>AI 手册</span></button>
        </div>
      </section>

      <div class="inspector-dock studio-inspector-dock">
        <section id="inspector-panel" class="inspector-panel studio-inspector-panel" aria-label="验收与图层面板" hidden>
          <div class="inspector-tabs studio-inspector-tabs" role="tablist" aria-label="检视视图">
            <button type="button" class="inspector-tab" role="tab" data-tab="qa" aria-selected="true">验收</button>
            <button type="button" class="inspector-tab" role="tab" data-tab="layers" aria-selected="false">图层</button>
            <button type="button" class="inspector-tab" role="tab" data-tab="animations" aria-selected="false">动画</button>
            <button type="button" class="inspector-tab" role="tab" data-tab="boards" aria-selected="false">画板</button>
          </div>
          <div id="inspector-body" class="inspector-body"></div>
        </section>
      </div>

      <div id="selection-bar" class="chrome selection-bar" role="toolbar" aria-label="选中对象操作" hidden>
        <div id="selection-bar-dynamic" class="selection-bar-dynamic"></div>
        <div id="selection-bar-single" class="selection-bar-single">
          <button type="button" id="edit-assembly-btn" class="qb-btn primary" hidden>${icon('moveParts')}<span>编辑部件</span></button>
          <button type="button" id="edit-layout-artboard-btn" class="qb-btn" data-tooltip="画布内直接拖动与缩放合并后的内部图层">${icon('moveParts')}<span>微调布局</span></button>
          <button type="button" id="aspect-artboard-btn" class="qb-btn" data-tooltip="切换 4:3 / 16:9 / 20:9 游戏画幅或生成多端对照">${icon('frame')}<span>画幅</span></button>
          <button type="button" id="safe-area-artboard-btn" class="qb-btn" aria-pressed="false" data-tooltip="开关游戏 UI 安全区与三分构图参考">${icon('rectangle')}<span>安全区</span></button>
          <span class="separator" aria-hidden="true"></span>
          <button type="button" id="review-artboard-btn" class="qb-btn" data-tooltip="给当前画板打评审标并写返修意见" data-tooltip-key="⇧R">${icon('stamp')}<span>评审</span></button>
          <button type="button" id="inspect-artboard-btn" class="qb-btn">${icon('sliders')}<span>详细</span></button>
          <span class="separator" aria-hidden="true"></span>
          <button type="button" id="download-svg-btn" class="qb-btn">${icon('download')}<span>下载</span></button>
          <button type="button" id="deliver-svg-btn" class="qb-btn primary" hidden>${icon('send')}<span>交付</span></button>
          <span class="separator" aria-hidden="true"></span>
          <button type="button" id="duplicate-artboard-btn" class="qb-btn icon-only" aria-label="复制画板" data-tooltip="复制副本" data-tooltip-key="⌘D">${icon('copy')}</button>
          <button type="button" id="lock-artboard-btn" class="qb-btn icon-only"
            aria-label="锁定画板" aria-pressed="false" data-tooltip="锁定 / 解锁" data-tooltip-key="⇧L">${icon('lock')}</button>
          <button type="button" id="delete-artboard-btn" class="qb-btn icon-only"
            aria-label="删除画板" data-tooltip="删除" data-tooltip-key="Del">${icon('trash')}</button>
        </div>
      </div>

      <div id="tool-options-bar" class="chrome tool-options-bar" role="toolbar" aria-label="工具属性" hidden></div>

      <section id="import-panel" class="chrome popover" aria-label="导入 SVG" hidden>
        <div class="popover-head">
          <h2>导入 SVG</h2>
          <div class="popover-head-actions">
            <button type="button" id="refresh-project-svgs" class="mini-icon-btn"
              aria-label="刷新项目 SVG" data-tooltip="刷新" hidden>${icon('refresh')}</button>
            <button type="button" id="close-import-panel" class="mini-icon-btn"
              aria-label="关闭">${icon('close')}</button>
          </div>
        </div>
        <div class="popover-body">
          <div id="project-svg-section" hidden>
            <input id="project-svg-filter" class="field-input" type="search"
              placeholder="搜索项目 assets/ 中的 SVG…" aria-label="搜索项目 SVG">
            <div id="project-svg-list" class="project-svg-list"></div>
          </div>
          <div class="popover-footer">
            <span id="import-hint" class="hint-text">支持拖入 / 粘贴 .svg 或 PNG/JPG/WebP 参考图</span>
            <button type="button" id="pick-local-svg" class="pill-btn primary">${icon('upload')}<span>本地文件</span></button>
          </div>
        </div>
      </section>

      <section id="deliver-panel" class="chrome popover" aria-label="交付到项目资源" hidden>
        <div class="popover-head">
          <h2>交付到项目资源</h2>
          <button type="button" id="close-deliver-panel" class="mini-icon-btn" aria-label="关闭">${icon('close')}</button>
        </div>
        <div class="popover-body">
          <div id="deliver-mode-group" class="seg-group compact" role="radiogroup" aria-label="交付格式">
            <button type="button" id="deliver-mode-svg" class="seg-btn" role="radio" aria-checked="true" aria-pressed="true">标准 SVG</button>
            <button type="button" id="deliver-mode-urhox-sprite" class="seg-btn" role="radio" aria-checked="false" aria-pressed="false">UrhoX 精灵表</button>
          </div>
          <label id="deliver-path-label" class="hint-text" for="deliver-path-input">目标路径（位于项目 assets/ 下，以 .svg 结尾）</label>
          <input id="deliver-path-input" class="field-input" type="text" placeholder="assets/svg/example.svg">
          <div id="deliver-svg-options" class="deliver-sub-options">
            <label class="hint-text" for="deliver-svg-profile">输出 Profile</label>
            <select id="deliver-svg-profile" class="field-input compact">
              <option value="raw">原始源稿 SVG（零改写）</option>
              <option value="web-css">标准动画 SVG（自动烘焙 Web CSS）</option>
              <option value="urhox-svg">UrhoX 静态矢量预检（不含 CSS 动画/滤镜）</option>
            </select>
          </div>
          <div id="deliver-sprite-options" class="deliver-sub-options" hidden>
            <div class="deliver-inline-grid">
              <label class="deliver-mini-field">
                <span class="hint-text">采样帧率</span>
                <select id="deliver-sprite-fps" class="field-input compact">
                  <option value="12">12 fps</option>
                  <option value="24">24 fps</option>
                  <option value="30" selected>30 fps</option>
                </select>
              </label>
              <label class="deliver-mini-field">
                <span class="hint-text">单帧尺寸</span>
                <select id="deliver-sprite-size" class="field-input compact">
                  <option value="128">128 px</option>
                  <option value="256" selected>256 px</option>
                  <option value="512">512 px</option>
                </select>
              </label>
            </div>
            <div id="deliver-sprite-preview" class="hint-text">预计产物：spritesheet.json · spritesheet.png · .meta</div>
          </div>
          <div id="deliver-capability-note" class="qa-base-drift-banner" hidden></div>
          <div class="popover-footer">
            <span id="deliver-hint" class="hint-text">默认交付到 assets/svg/</span>
            <button type="button" id="confirm-deliver-btn" class="pill-btn primary">${icon('send')}<span>确认交付</span></button>
          </div>
        </div>
      </section>

      <section id="compose-panel" class="chrome popover compose-popover" aria-label="组合装配多件 SVG" hidden>
        <div class="popover-head">
          <h2>新建组合装配</h2>
          <button type="button" id="close-compose-panel" class="mini-icon-btn" aria-label="关闭">${icon('close')}</button>
        </div>
        <div class="popover-body">
          <div class="compose-preview-stage">
            <div id="compose-preview-canvas" class="compose-preview-canvas"></div>
          </div>
          <input id="compose-title-input" class="field-input" type="text" placeholder="组合名称（例如：主角完整组合）" aria-label="组合名称">
          <div class="compose-size-row">
            <label class="compose-num-field"><span>宽</span><input id="compose-width-input" class="field-input" type="number" min="32" max="4096" value="420"></label>
            <label class="compose-num-field"><span>高</span><input id="compose-height-input" class="field-input" type="number" min="32" max="4096" value="420"></label>
          </div>
          <div class="hint-text">勾选要叠合的部件（创建后可在画布中直接拖拽调整位置与大小）</div>
          <div id="compose-parts-list" class="project-svg-list"></div>
          <div class="popover-footer">
            <span id="compose-hint" class="hint-text">至少选择 1 个画板</span>
            <button type="button" id="confirm-compose-btn" class="pill-btn primary">${icon('compose')}<span>创建组合</span></button>
          </div>
        </div>
      </section>

      <section id="shortcuts-panel" class="chrome popover shortcuts-popover" aria-label="快捷键速查" hidden>
        <div class="popover-head">
          <h2>快捷键速查</h2>
          <button type="button" id="close-shortcuts-panel" class="mini-icon-btn" aria-label="关闭">${icon('close')}</button>
        </div>
        <div class="popover-body shortcuts-grid">
          <div class="shortcut-row"><span>选择 / 抓手工具</span><span><kbd>V</kbd> / <kbd>H</kbd></span></div>
          <div class="shortcut-row"><span>矩形框 / 分区 / 文本 / 便签</span><span><kbd>R</kbd> / <kbd>F</kbd> / <kbd>T</kbd> / <kbd>S</kbd></span></div>
          <div class="shortcut-row"><span>画笔 / 箭头 / 印章</span><span><kbd>P</kbd> / <kbd>A</kbd> / <kbd>E</kbd></span></div>
          <div class="shortcut-row"><span>对选中画板快速打评审标</span><span><kbd>Shift</kbd> + <kbd>R</kbd></span></div>
          <div class="shortcut-row"><span>箭头按 45° 吸附 / 画笔拉直 / 矩形与分区画正方形</span><span><kbd>Shift</kbd> + 拖拽</span></div>
          <div class="shortcut-row"><span>移动时锁定水平或垂直方向</span><span><kbd>Shift</kbd> + 拖拽</span></div>
          <div class="shortcut-row"><span>从中心画框或对称缩放；移动时禁用吸附</span><span><kbd>Alt</kbd> + 拖拽</span></div>
          <div class="shortcut-row"><span>缩放时切换比例约束（SVG、图片默认等比）</span><span><kbd>Shift</kbd> + 拖拽</span></div>
          <div class="shortcut-row"><span>按住临时平移 / 任意处拖拽平移</span><span><kbd>Space</kbd> / <kbd>中键</kbd></span></div>
          <div class="shortcut-row"><span>快速搜索与跳转</span><span><kbd>⌘K</kbd></span></div>
          <div class="shortcut-row"><span>分区导览鸟瞰 / 微缩导航图</span><span><kbd>Tab</kbd> / <kbd>M</kbd></span></div>
          <div class="shortcut-row"><span>锁定 / 解锁选中对象</span><span><kbd>⇧L</kbd></span></div>
          <div class="shortcut-row"><span>撤销 / 重做 / 复制副本</span><span><kbd>⌘Z</kbd> / <kbd>⌘⇧Z</kbd> / <kbd>⌘D</kbd></span></div>
          <div class="shortcut-row"><span>复制 / 粘贴（支持 SVG 与图片）</span><span><kbd>⌘C</kbd> / <kbd>⌘V</kbd></span></div>
          <div class="shortcut-row"><span>打组 / 取消打组</span><span><kbd>⌘G</kbd> / <kbd>⌘⇧G</kbd></span></div>
          <div class="shortcut-row"><span>新建 SVG / 组合装配 / 试玩沙盒</span><span><kbd>N</kbd> / <kbd>C</kbd> / <kbd>G</kbd></span></div>
          <div class="shortcut-row"><span>验收面板 / 图层树 / 多轨时间轴</span><span><kbd>I</kbd> / <kbd>L</kbd> / <kbd>⇧T</kbd></span></div>
          <div class="shortcut-row"><span>播放暂停 / 逐帧步进 / 切换底稿</span><span><kbd>K</kbd> / <kbd>, .</kbd> / <kbd>⇧B</kbd></span></div>
          <div class="shortcut-row"><span>左右镜像 / 枢轴标尺</span><span><kbd>⇧H</kbd> / <kbd>O</kbd></span></div>
          <div class="shortcut-row"><span>微移 1px / 10px</span><span><kbd>↑↓←→</kbd> / <kbd>Shift</kbd></span></div>
          <div class="shortcut-row"><span>适应画布 / 100% / 缩放</span><span><kbd>⌘0</kbd> / <kbd>⌘1</kbd> / <kbd>⌘±</kbd></span></div>
          <div class="shortcut-row"><span>删除选中 / 取消选中</span><span><kbd>Del</kbd> / <kbd>Esc</kbd></span></div>
        </div>
      </section>

      <section id="canvas-settings-panel" class="chrome popover canvas-settings-popover" aria-label="画布设置" hidden>
        <div class="popover-head">
          <h2>画布设置</h2>
          <button type="button" id="close-canvas-settings-panel" class="mini-icon-btn" aria-label="关闭">${icon('close')}</button>
        </div>
        <div class="popover-body canvas-settings-body">
          <div class="canvas-settings-section">
            <span class="canvas-settings-label">画布背景</span>
            <div class="bg-preset-grid" role="radiogroup" aria-label="画布背景">
              <button type="button" class="bg-preset-card" role="radio" data-canvas-bg="dots" aria-checked="true" aria-pressed="true">
                <span class="bg-preset-thumb" data-preview="dots" aria-hidden="true">
                  <span class="bg-preview-card"></span>
                  <span class="bg-preset-check"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.3 5 8.8 9.5 3.6"/></svg></span>
                </span>
                <span class="bg-preset-name">默认点阵</span>
              </button>
              <button type="button" class="bg-preset-card" role="radio" data-canvas-bg="studio" aria-checked="false" aria-pressed="false" tabindex="-1">
                <span class="bg-preset-thumb" data-preview="studio" aria-hidden="true">
                  <span class="bg-preview-card"></span>
                  <span class="bg-preset-check"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.3 5 8.8 9.5 3.6"/></svg></span>
                </span>
                <span class="bg-preset-name">柔光工坊</span>
              </button>
              <button type="button" class="bg-preset-card" role="radio" data-canvas-bg="blueprint" aria-checked="false" aria-pressed="false" tabindex="-1">
                <span class="bg-preset-thumb" data-preview="blueprint" aria-hidden="true">
                  <span class="bg-preview-card"></span>
                  <span class="bg-preset-check"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.3 5 8.8 9.5 3.6"/></svg></span>
                </span>
                <span class="bg-preset-name">精密方格</span>
              </button>
            </div>
          </div>
          <div id="canvas-bg-color-row" class="bg-color-section" hidden>
            <div class="bg-color-head">
              <span class="canvas-settings-label">背景色调</span>
              <div class="bg-color-meta">
                <span id="canvas-bg-color-hex" class="bg-color-hex">${DEFAULT_CANVAS_BG_COLORS.studio.toUpperCase()}</span>
                <button type="button" id="canvas-bg-color-reset" class="bg-color-reset" hidden>重置</button>
              </div>
            </div>
            <div class="bg-swatch-row" role="group" aria-label="自定义画布色调">
              ${CANVAS_BG_SWATCHES.map(({ hex, label }) => `<button type="button" class="bg-swatch-btn" data-bg-swatch="${hex}" aria-label="${label}" aria-pressed="false" title="${label}" style="--swatch:${hex}"></button>`).join('')}
              <label class="bg-color-picker" title="自定义任意颜色" data-custom-active="false">
                <span id="canvas-bg-color-dot" class="bg-color-picker-dot" aria-hidden="true"></span>
                <input type="color" id="canvas-bg-color-input" aria-label="自定义背景颜色" value="${DEFAULT_CANVAS_BG_COLORS.studio}">
              </label>
            </div>
          </div>
          <div class="canvas-settings-section">
            <span class="canvas-settings-label">SVG 与工作台偏好</span>
            <label class="canvas-pref-row">
              <span>显示卡片类型徽章图标（SVG / 图片 / 验收台）</span>
              <input type="checkbox" id="pref-show-type-badges" checked>
            </label>
            <label class="canvas-pref-row">
              <span>工作室选中卡片时自动展开详情栏</span>
              <input type="checkbox" id="pref-auto-open-inspector" checked>
            </label>
          </div>
          <div class="canvas-settings-section">
            <span class="canvas-settings-label">图片与生图偏好</span>
            <label class="canvas-pref-select-row">
              <span>默认生图渠道</span>
              <select id="pref-image-provider" class="canvas-pref-select">
                <option value="maker" selected>Maker 内置生图</option>
                <option value="custom">自定义图像 API</option>
                <option value="mcp">仅建画布待办 (MCP)</option>
              </select>
            </label>
            <label class="canvas-pref-select-row">
              <span>默认画幅比例</span>
              <select id="pref-aspect-ratio" class="canvas-pref-select">
                <option value="1:1">1:1 方形</option>
                <option value="16:9">16:9 横版</option>
                <option value="9:16">9:16 竖版</option>
                <option value="4:3">4:3 标准</option>
                <option value="3:4">3:4 竖图</option>
              </select>
            </label>
            <label class="canvas-pref-select-row">
              <span>透明图默认底色</span>
              <select id="pref-image-backdrop" class="canvas-pref-select">
                <option value="checker">棋盘格</option>
                <option value="none">透明无底</option>
                <option value="dark">深色底</option>
                <option value="light">浅色底</option>
              </select>
            </label>
          </div>
          <label class="canvas-performance-option">
            <span class="canvas-performance-option-label">性能监控 <small>Debug</small></span>
            <span class="perf-switch">
              <input type="checkbox" id="canvas-performance-toggle" role="switch" aria-controls="canvas-performance-panel">
              <span class="perf-switch-track" aria-hidden="true"></span>
            </span>
          </label>
        </div>
      </section>

      <section id="canvas-performance-panel" class="chrome canvas-performance-panel" aria-labelledby="canvas-performance-title" data-health="idle" data-compact="false" hidden>
        <header class="perf-head" title="拖动移动位置，双击收起 / 展开">
          <span class="perf-head-left">
            <span class="perf-dot" aria-hidden="true"></span>
            <h2 id="canvas-performance-title">性能监控</h2>
            <span id="canvas-performance-state" class="perf-state-pill">采样中</span>
            <span id="canvas-performance-frames" class="perf-compact-readout">等待采样</span>
          </span>
          <span class="perf-head-actions">
            <button type="button" id="canvas-performance-collapse" class="perf-icon-btn" aria-label="收起性能监控" aria-pressed="false" title="收起为迷你条">${icon('minus')}</button>
            <button type="button" id="canvas-performance-export" class="perf-icon-btn" aria-label="导出性能报告" title="导出性能报告">${icon('download')}</button>
            <button type="button" id="canvas-performance-clear" class="perf-icon-btn" aria-label="清空性能记录" title="清空记录">${icon('refresh')}</button>
            <button type="button" id="canvas-performance-close" class="perf-icon-btn" aria-label="关闭性能监控" title="关闭">${icon('close')}</button>
          </span>
        </header>
        <div class="perf-body">
          <div class="perf-hero">
            <div class="perf-fps-block">
              <div class="perf-fps-line">
                <span id="canvas-performance-fps" class="perf-fps-num">--</span>
                <span class="perf-fps-unit">FPS</span>
              </div>
              <div id="canvas-performance-spark" class="perf-spark" aria-hidden="true"></div>
            </div>
            <div class="perf-stats-grid">
              <div class="perf-stat-cell">
                <span class="perf-stat-key">P95</span>
                <span id="canvas-performance-p95" class="perf-stat-val">--</span>
              </div>
              <div class="perf-stat-cell">
                <span class="perf-stat-key">峰值</span>
                <span id="canvas-performance-worst" class="perf-stat-val">--</span>
              </div>
            </div>
          </div>
          <div id="canvas-performance-iframe" class="perf-iframe-pill" hidden></div>
          <div class="perf-section-head">
            <span>最近操作</span>
            <span class="perf-section-unit">耗时</span>
          </div>
          <div id="canvas-performance-activities" class="canvas-performance-activities" tabindex="0" aria-label="操作耗时"></div>
        </div>
      </section>

      <div id="tools-dock" class="chrome tools" data-dock="bottom" role="group" aria-label="画布工具">
        <div id="tool-indicator" class="tool-indicator" aria-hidden="true"></div>
        <button type="button" id="dock-grip" class="dock-grip" aria-label="拖动停靠工具栏"
          data-tooltip="拖动贴边停靠（底/左/右/顶）">${icon('grip')}</button>
        <button type="button" data-tool="select" class="icon-button" aria-label="选择"
          aria-pressed="true" aria-keyshortcuts="V" data-tooltip="选择" data-tooltip-key="V">${icon('select')}</button>
        <button type="button" data-tool="hand" class="icon-button" aria-label="抓手"
          aria-pressed="false" aria-keyshortcuts="H" data-tooltip="抓手" data-tooltip-key="H">${icon('hand')}</button>
        <button type="button" data-tool="frame" class="icon-button" aria-label="分区"
          aria-pressed="false" aria-keyshortcuts="F" data-tooltip="分区" data-tooltip-key="F">${icon('frame')}</button>
        <button type="button" data-tool="rectangle" class="icon-button" aria-label="矩形框"
          aria-pressed="false" aria-keyshortcuts="R" data-tooltip="矩形框（Shift 画正方形）" data-tooltip-key="R">${icon('rectangle')}</button>
        <button type="button" data-tool="text" class="icon-button" aria-label="文本"
          aria-pressed="false" aria-keyshortcuts="T" data-tooltip="文本" data-tooltip-key="T">${icon('text')}</button>
        <button type="button" data-tool="note" class="icon-button" aria-label="便签"
          aria-pressed="false" aria-keyshortcuts="S" data-tooltip="便签" data-tooltip-key="S">${icon('note')}</button>
        <button type="button" data-tool="pen" class="icon-button" aria-label="画笔"
          aria-pressed="false" aria-keyshortcuts="P" data-tooltip="画笔（Shift 拉直）" data-tooltip-key="P">${icon('pen')}</button>
        <button type="button" data-tool="arrow" class="icon-button" aria-label="箭头"
          aria-pressed="false" aria-keyshortcuts="A" data-tooltip="箭头（Shift 按 45° 吸附）" data-tooltip-key="A">${icon('arrow')}</button>
        <button type="button" data-tool="stamp" class="icon-button" aria-label="印章"
          aria-pressed="false" aria-keyshortcuts="E" data-tooltip="印章" data-tooltip-key="E">${icon('stamp')}</button>
        <span class="separator" aria-hidden="true"></span>
        <button type="button" id="add-svg-btn" class="icon-button" aria-label="新建 SVG"
          aria-keyshortcuts="N" data-tooltip="新建 SVG" data-tooltip-key="N">${icon('filePlus')}</button>
        <button type="button" id="import-svg-btn" class="icon-button" aria-label="导入 SVG"
          data-tooltip="导入 SVG">${icon('upload')}</button>
        <button type="button" id="compose-svg-btn" class="icon-button" aria-label="组合装配"
          aria-keyshortcuts="C" data-tooltip="组合装配" data-tooltip-key="C">${icon('compose')}</button>
        <button type="button" id="add-sandbox-btn" class="icon-button" aria-label="新建 iframe 验收台"
          aria-keyshortcuts="G" data-tooltip="新建验收台" data-tooltip-key="G">${icon('gamepad')}</button>
      </div>

      <section id="workbench-dock" class="studio-workbench-dock" aria-label="多轨时间轴工作台" hidden>
        <div id="workbench-dock-resize" class="studio-dock-resize" role="separator" aria-orientation="horizontal" aria-label="拖拽调整工作台高度"></div>
        <div id="workbench-dock-body" class="studio-dock-body"></div>
      </section>

      <footer id="studio-status-bar" class="studio-status-bar" aria-label="工作台状态栏">
        <div class="studio-status-left">
          <button type="button" id="copy-canvas-id" class="studio-status-btn canvas-id-copy"
            aria-label="复制画布 ID" hidden><span>画布 ID</span>${icon('copy')}</button>
          <span id="status-board-meta" class="studio-status-meta">就绪</span>
        </div>
        <div class="studio-status-right">
          <button type="button" id="status-timeline-btn" class="studio-status-timeline-btn" hidden
            aria-pressed="false">▴ 多轨时间轴</button>
          <span class="separator" aria-hidden="true"></span>
          <div class="zoom studio-status-zoom" role="group" aria-label="画布视图">
            <button type="button" id="minimap-toggle-btn" class="studio-status-icon" aria-label="微缩导航图"
              aria-pressed="false" aria-keyshortcuts="M" data-tooltip="微缩导航图" data-tooltip-key="M">${icon('map')}</button>
            <button type="button" id="shortcuts-btn" class="studio-status-icon" aria-label="快捷键"
              aria-keyshortcuts="?" data-tooltip="快捷键" data-tooltip-key="?">${icon('keyboard')}</button>
            <button type="button" id="canvas-settings-btn" class="studio-status-icon" aria-label="画布设置"
              aria-expanded="false" aria-controls="canvas-settings-panel" data-tooltip="画布设置">${icon('settings')}</button>
            <span class="separator" aria-hidden="true"></span>
            <button type="button" id="zoom-out" class="studio-status-icon" aria-label="缩小" data-tooltip="缩小" data-tooltip-key="⌘-">${icon('minus')}</button>
            <button type="button" id="reset-view" class="zoom-readout" aria-label="适应画布" data-tooltip="适应画布" data-tooltip-key="⌘0"><output id="zoom-value">100%</output></button>
            <button type="button" id="zoom-in" class="studio-status-icon" aria-label="放大" data-tooltip="放大" data-tooltip-key="⌘+">${icon('plus')}</button>
          </div>
        </div>
      </footer>

      <div id="confirm-backdrop" class="modal-backdrop" hidden>
        <section id="confirm-modal" class="modal-card confirm-popover" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
          <div class="popover-head">
            <h2 id="confirm-title">确认操作</h2>
            <button type="button" id="confirm-close-btn" class="mini-icon-btn" aria-label="关闭">${icon('close')}</button>
          </div>
          <div class="popover-body">
            <p id="confirm-message" class="confirm-message"></p>
            <div class="popover-footer confirm-footer">
              <button type="button" id="confirm-cancel-btn" class="pill-btn">取消</button>
              <button type="button" id="confirm-ok-btn" class="pill-btn primary">确定</button>
            </div>
          </div>
        </section>
      </div>

      <div id="spec-doc-backdrop" class="modal-backdrop" hidden>
        <section id="spec-doc-modal" class="modal-card spec-doc-popover" role="dialog" aria-modal="true" aria-labelledby="spec-doc-title">
          <div class="spec-doc-shell">
            <aside class="spec-doc-sidebar" aria-label="文档目录">
              <div class="spec-doc-sidebar-head">
                <h2 id="spec-doc-title">内置规范与 AI 手册</h2>
              </div>
              <nav id="spec-doc-tabs" class="spec-doc-tabs" role="tablist" aria-orientation="vertical"></nav>
            </aside>
            <div class="spec-doc-main">
              <header class="spec-doc-topbar">
                <div class="spec-doc-meta">
                  <span id="spec-doc-category" class="spec-doc-category-pill" hidden></span>
                  <p id="spec-doc-desc" class="spec-doc-desc"></p>
                </div>
                <div class="spec-doc-topbar-actions">
                  <button type="button" id="spec-doc-copy-btn" class="pill-btn">复制全文交给 AI</button>
                  <button type="button" id="spec-doc-download-btn" class="pill-btn primary">${icon('download')}<span>下载</span></button>
                  <span class="stage-head-sep" aria-hidden="true"></span>
                  <button type="button" id="spec-doc-maximize-btn" class="stage-window-btn stage-window-icon" aria-label="最大化" title="最大化" aria-pressed="false">${icon('rectangle')}</button>
                  <button type="button" id="spec-doc-close-btn" class="stage-window-btn stage-window-icon stage-window-close" aria-label="关闭" title="关闭">${icon('close')}</button>
                </div>
              </header>
              <div class="spec-doc-content">
                <textarea id="spec-doc-code" class="spec-doc-code" readonly spellcheck="false"></textarea>
                <article id="spec-doc-reader" class="spec-doc-reader" tabindex="0" aria-label="指南正文" hidden></article>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div id="stage-modal-backdrop" class="modal-backdrop stage-modal-backdrop" hidden>
        <section id="stage-modal" class="modal-card stage-modal" role="dialog" aria-labelledby="stage-modal-title" tabindex="-1">
          <header class="stage-modal-head">
            <div class="stage-modal-title-group">
              <span class="stage-modal-dot" aria-hidden="true"></span>
              <h2 id="stage-modal-title">项目验收台</h2>
            </div>
            <div class="stage-window-actions">
              <button type="button" id="stage-modal-info-btn" class="stage-window-btn" aria-label="页面与背景设置" title="页面与背景设置" aria-controls="stage-modal-inspector" aria-pressed="false">${icon('sliders')}<span>设置</span></button>
              <button type="button" id="stage-modal-log-btn" class="stage-window-btn" aria-controls="stage-modal-logs" aria-expanded="false"><span class="stage-log-icon" aria-hidden="true">›_</span>日志</button>
              <button type="button" id="stage-modal-refresh-btn" class="stage-window-btn" title="刷新页面">刷新</button>
              <button type="button" id="stage-modal-guide-btn" class="stage-window-btn">接入指引</button>
              <span class="stage-head-sep" aria-hidden="true"></span>
              <button type="button" id="stage-modal-minimize-btn" class="stage-window-btn stage-window-icon" aria-label="最小化" title="最小化">${icon('minus')}</button>
              <button type="button" id="stage-modal-maximize-btn" class="stage-window-btn stage-window-icon" aria-label="最大化" title="最大化" aria-pressed="false">${icon('rectangle')}</button>
              <button type="button" id="stage-modal-close-btn" class="stage-window-btn stage-window-icon stage-window-close" aria-label="关闭" title="关闭">${icon('close')}</button>
            </div>
          </header>
          <details class="stage-source-diagnostics"><summary>权威源诊断</summary><div id="stage-source-diagnostics"></div></details>
          <div class="stage-modal-body">
            <div id="stage-modal-web" class="stage-modal-web"></div>
            <aside id="stage-modal-inspector" class="stage-modal-inspector" aria-label="验收台设置" hidden></aside>
          </div>
          <section id="stage-modal-logs" class="stage-modal-logs" aria-labelledby="stage-log-title" hidden>
            <header>
              <h3 id="stage-log-title">验收台日志</h3>
              <div class="stage-log-actions">
                <button type="button" id="stage-log-copy" class="stage-window-btn">复制</button>
                <button type="button" id="stage-log-export" class="stage-window-btn">导出</button>
              </div>
            </header>
            <div id="stage-log-output" class="stage-log-output" role="log" aria-labelledby="stage-log-title" tabindex="0"></div>
          </section>
        </section>
      </div>
      <div id="stage-minimized-dock" class="stage-minimized-dock chrome" hidden>
        <div id="stage-minimized-pill" class="stage-minimized-pill">
          <button type="button" id="stage-minimized-restore-btn" class="stage-window-btn stage-minimized-restore" aria-label="还原验收窗口" title="还原验收窗口">${icon('rectangle')} <span id="stage-minimized-title"></span></button>
          <button type="button" id="stage-minimized-close-btn" class="stage-window-btn stage-window-close" aria-label="关闭验收窗口" title="关闭验收窗口">${icon('close')}</button>
        </div>
      </div>

      <div id="context-menu" class="chrome menu context-menu" role="menu" hidden></div>
      <div id="canvas-tooltip" class="canvas-tooltip" role="tooltip" aria-hidden="true"></div>
      <input id="local-svg-input" type="file" accept=".svg,.json,image/svg+xml,image/png,image/jpeg,image/webp,image/gif" multiple hidden>
      <input id="canvas-bundle-input" type="file" accept=".smc,.json,application/json" hidden>
    </main>
    <script>${script}</script>
  </body>
</html>`;
}
