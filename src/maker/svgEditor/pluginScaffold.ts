import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { SvgStoreError } from './model.js';
import {
  MAKER_SVG_HOST_CAPABILITIES,
  MAKER_SVG_PLUGIN_PROTOCOL,
  validatePluginId,
} from './pluginProtocol.js';
import { SVG_BOARD_RUNTIME_PATH } from './boardRuntime.js';

const theme = `
:root { color-scheme: dark; --bg: #16191e; --panel: #21252b; --fg: #e2e8f0; --line: #505968; --accent: #8dbaff }
:root[data-theme="light"] { color-scheme: light; --bg: #fafbfd; --panel: #eef1f5; --fg: #171b23; --line: #a7b2c2; --accent: #215b9c }
* { box-sizing: border-box } body { margin: 0; background: var(--bg); color: var(--fg); font: 14px system-ui }
main { display: grid; grid-template-columns: minmax(0,1fr) 10px var(--sidebar, 250px); min-height: 100vh }
.scene { position: relative; min-width: 0; min-height: 240px; height: 100vh; padding: 12px; display:grid; place-items:center }
.board { width:100%; height:100%; min-height: 0 } .scene [role="status"] { position:absolute; inset-inline:12px; text-align:center; pointer-events:none }
aside { background: var(--panel); min-width:0; padding: 16px; overflow:auto }
.split { cursor: col-resize; touch-action: none; background: var(--line) }
label { display:grid; gap:4px; margin-block: 10px } button { margin-block: 8px }
input,select { width: 100%; accent-color:var(--accent) }
`;

const bridge = `
type Board = { id: string; title: string; hasTimeline: boolean; animationIds: string[]; contentHash: string; mutationRevision: number };
type Context = { artboards: Board[]; hostCapabilities?: string[]; theme?: string; hotReloadState?: Snapshot; spec?: { autoPlay?: boolean; playbackSpeed?: number } };
export type Snapshot = { boardId: string; animationId: string; segmentId?: string; time: number; playing: boolean; speed: number; sidebar: number };
export type Source = { svg: string; spec: unknown; contentHash: string; mutationRevision: number };
type AnchorEdit = { layerId: string; name?: string; point: [number, number] };
type MetaPatch = { tags?: string[]; assetKind?: string; controlDefaults?: Record<string, string | number | boolean> };
type WritebackResult = { nodeId: string; requestId: string; ok: boolean; cancelled?: boolean; error?: string; mutationRevision?: number };
const protocol = '__PROTOCOL__';
export const requiredCapabilities = __CAPABILITIES__;

export function connect(handlers: {
  context: (value: Context) => void;
  changed: (nodeId: string, changed: string[]) => void;
  active: (value: boolean) => void;
  snapshot: () => Snapshot;
  writebackResult?: (result: WritebackResult) => void;
  source: (message: { nodeId: string; requestId: string; ok: boolean; error?: string } & Partial<Source>) => void;
}) {
  const stageId = new URLSearchParams(location.search).get('stageId');
  const launchToken = new URLSearchParams(location.hash.slice(1)).get('makerLaunch');
  if (!stageId || !launchToken || parent === window) throw new Error('Open this plugin from an installed Maker stage.');
  const { port1, port2 } = new MessageChannel();
  const send = (type: string, data: object = {}) => port1.postMessage({ protocol, stageId, type, ...data });
  port1.onmessage = ({ data }) => {
    if (data?.protocol !== protocol || data.stageId !== stageId) return;
    if (data.theme === 'dark' || data.theme === 'light') document.documentElement.dataset.theme = data.theme;
    switch (data.type) {
      case 'maker:init':
      case 'maker:canvas-updated': handlers.context(data); break;
      case 'maker:node-updated': handlers.changed(data.nodeId, data.changed); break;
      case 'maker:lifecycle': handlers.active(data.active); break;
      case 'maker:prepare-reload': send('maker:state-snapshot', { state: handlers.snapshot() }); break;
      case 'maker:svg-response': handlers.source(data); break;
      case 'maker:writeback-result': handlers.writebackResult?.(data); break;
    }
  };
  parent.postMessage({ protocol, stageId, type: 'maker:ready', launchToken }, location.origin, [port2]);
  const baseline = (source: Source) => ({ expectedMutationRevision: source.mutationRevision, expectedContentHash: source.contentHash });
  return {
    read: (nodeId: string, requestId: string) => send('maker:request-svg', { nodeId, requestId, format: 'runtime' }),
    commitAnchors: (nodeId: string, requestId: string, source: Source, anchors: AnchorEdit[], note?: string) =>
      send('maker:commit-board-anchors', { nodeId, requestId, ...baseline(source), anchors, note }),
    patchMeta: (nodeId: string, requestId: string, source: Source, patch: MetaPatch, note?: string) =>
      send('maker:patch-board-meta', { nodeId, requestId, ...baseline(source), patch, note }),
    close: () => port1.close(),
  };
}
export type { Board };
`;

const app = `
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { connect, requiredCapabilities, type Board, type Snapshot } from './bridge';
import './style.css';

type Player = {
  seek: (time: number) => void;
  play: (speed?: number) => void;
  pause: () => void;
  advance: (elapsedMs: number, speed?: number) => void;
  selectAnimation: (id?: string) => boolean;
  selectSegment: (id?: string) => boolean;
  readonly segments: readonly { id: string; label: string }[];
  readonly segmentId?: string;
  readonly durationMs: number;
  readonly time: number;
  readonly playing: boolean;
  dispose: () => void;
};
declare global { interface Window { MakerSvgBoardRuntime?: { mountBoard: (host: HTMLElement, markup: string, spec: unknown, options: { nodeId: string }) => Player } } }

function AdaptiveSlider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [range, setRange] = useState<[number, number]>([0.25, 2]);
  const bounded = (v: number): [number, number] => [Math.min(range[0], v - Math.max(0.05, Math.abs(v) * 0.1)), Math.max(range[1], v + Math.max(0.05, Math.abs(v) * 0.1))];
  const update = (v: number) => {
    if (!Number.isFinite(v)) return;
    if (v < range[0] || v > range[1]) setRange(bounded(v));
    onChange(v);
  };
  return <label>{label}<input aria-label={label + ' value'} type="number" value={value} step="any" onChange={(e) => update(e.target.valueAsNumber)} />
    <input aria-label={label} type="range" min={Math.min(range[0], value)} max={Math.max(range[1], value)} step="any" value={value} onChange={(e) => update(e.target.valueAsNumber)} /></label>;
}

function App() {
  const live = useRef<Snapshot>({ boardId: '', animationId: '', time: 0, playing: true, speed: 1, sidebar: 250 });
  const sequence = useRef(0);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<Player>();
  const bridge = useRef<ReturnType<typeof connect>>();
  const [boardList, setBoards] = useState<Board[]>([]);
  const [message, status] = useState('Connecting to Maker…');
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);
  const state = live.current;
  const read = () => {
    const nodeId = live.current.boardId;
    player.current?.dispose();
    player.current = undefined;
    if (nodeId) { status('Reading bound board…'); bridge.current?.read(nodeId, String(++sequence.current)); }
  };
  useEffect(() => {
    let active = false;
    let frame = 0;
    let last = 0;
    let ready = false;
    let animations: string[] = [];
    const tick = (now: number) => {
      if (!active) return;
      const current = live.current;
      const instance = player.current;
      if (last && current.playing && instance?.playing) {
        instance.advance(now - last, current.speed);
        current.time = instance.time;
        if (current.segmentId !== (instance.segmentId ?? '') || !instance.playing) {
          current.segmentId = instance.segmentId ?? '';
          current.playing = instance.playing;
          refresh();
        }
      }
      last = now;
      frame = requestAnimationFrame(tick);
    };
    const lifecycle = (next: boolean) => {
      if (active === next) return;
      active = next;
      last = 0;
      cancelAnimationFrame(frame);
      if (active) frame = requestAnimationFrame(tick);
    };
    let timeout = window.setTimeout(() => status('Maker connection timed out. Verify that this host supports the plugin bridge.'), 8000);
    try {
      bridge.current = connect({
        context(data) {
          window.clearTimeout(timeout);
          const missing = requiredCapabilities.filter((capability) => !data.hostCapabilities?.includes(capability));
          if (missing.length || !window.MakerSvgBoardRuntime) {
            status('Upgrade Maker. Missing host capabilities: ' + (missing.join(', ') || 'board-runtime-v1'));
            return;
          }
          if (!ready) {
            Object.assign(live.current, { playing: data.spec?.autoPlay ?? true, speed: data.spec?.playbackSpeed ?? 1 }, data.hotReloadState);
            ready = true;
          }
          setBoards(data.artboards);
          const previous = live.current.boardId;
          const board = data.artboards.find(({ id }) => id === previous) ?? data.artboards[0];
          if (!board) { live.current.boardId = ''; animations = []; read(); status('No bound boards. Add a board in stage settings.'); return; }
          live.current.boardId = board.id;
          animations = board.animationIds;
          if (board.id !== previous || (!player.current && !sequence.current)) read();
        },
        changed(nodeId, changed) {
          if (nodeId === live.current.boardId && changed.some((part) => part === 'svg' || part === 'spec' || part === 'meta')) read();
        },
        active: lifecycle,
        snapshot: () => ({ ...live.current }),
        source(data) {
          if (data.nodeId !== live.current.boardId || data.requestId !== String(sequence.current)) return;
          const runtime = window.MakerSvgBoardRuntime;
          if (!data.ok || !data.svg || !runtime || !host.current) { status(data.error ?? 'Board SVG unavailable.'); return; }
          try {
            const current = live.current;
            const instance = runtime.mountBoard(host.current, data.svg, data.spec, { nodeId: current.boardId });
            player.current = instance;
            const missingClip = current.animationId && !instance.selectAnimation(current.animationId);
            if (current.segmentId !== undefined) instance.selectSegment(current.segmentId || undefined);
            if (current.time) instance.seek(current.time);
            if (current.playing) instance.play(current.speed);
            current.time = instance.time;
            current.segmentId = instance.segmentId ?? '';
            status(missingClip ? 'Selected animation unavailable: ' + current.animationId : animations.length || instance.durationMs ? '' : 'This board has no animation clips.');
            refresh();
          } catch (error) { status(String(error)); }
        },
      });
    } catch (error) { window.clearTimeout(timeout); status(String(error)); }
    return () => { window.clearTimeout(timeout); lifecycle(false); bridge.current?.close(); player.current?.dispose(); };
  }, []);
  const toggle = () => {
    state.playing = !state.playing;
    if (state.playing) player.current?.play(state.speed);
    else player.current?.pause();
    refresh();
  };
  return <main style={{ '--sidebar': state.sidebar + 'px' } as React.CSSProperties} onKeyDown={(e) => {
    if (e.code === 'Space' && e.target === e.currentTarget) { e.preventDefault(); toggle(); }
  }} tabIndex={0}>
    <div className="scene"><div ref={host} className="board" />{message && <p role="status">{message}</p>}</div>
    <div className="split" role="separator" aria-label="Panel width" aria-orientation="vertical" tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); state.sidebar = Math.max(140, Math.min(480, state.sidebar + (e.key === 'ArrowLeft' ? 16 : -16))); refresh(); } }}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) { state.sidebar = Math.max(140, Math.min(480, innerWidth - e.clientX)); refresh(); } }} />
    <aside>
      <label>Board<select value={state.boardId} onChange={(e) => { state.boardId = e.target.value; state.animationId = ''; state.segmentId = undefined; state.time = 0; read(); refresh(); }}>
        {!boardList.length && <option value="">No board</option>}{boardList.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}</select></label>
      <label>Animation<select value={state.animationId} onChange={(e) => { state.animationId = e.target.value;
        const instance = player.current;
        if (instance?.selectAnimation(state.animationId || undefined)) {
          state.time = instance.time;
          state.segmentId = instance.segmentId ?? '';
          status('');
        }
        refresh(); }}>
        <option value="">Default</option>{boardList.find(({ id }) => id === state.boardId)?.animationIds.map((id) => <option key={id}>{id}</option>)}</select></label>
      {Boolean(player.current?.segments.length) && <label>Segment<select value={state.segmentId ?? ''} onChange={(e) => {
        const instance = player.current;
        if (instance?.selectSegment(e.target.value || undefined)) {
          state.segmentId = instance.segmentId ?? '';
          state.time = instance.time;
          refresh();
        }
      }}><option value="">Full timeline</option>{player.current?.segments.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select></label>}
      <AdaptiveSlider label="Playback speed" value={state.speed} onChange={(value) => { state.speed = value; refresh(); }} />
      <button onClick={toggle}>{state.playing ? 'Pause' : 'Play'}</button>
      <details><summary>Keyboard shortcuts</summary><p>Space toggles playback when the stage has focus. Arrow keys resize the focused divider.</p></details>
    </aside>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);
`;

export function scaffoldSvgPlugin(
  directory: string,
  options: { pluginId?: string; name?: string; force?: boolean } = {}
) {
  const dir = path.resolve(directory);
  const pluginId =
    options.pluginId ??
    (path
      .basename(dir)
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^[^a-z0-9]+/, '')
      .slice(0, 48) ||
      'canvas-plugin');
  if (!validatePluginId(pluginId)) throw new SvgStoreError('插件 ID 无效。', 400, 'INVALID_PLUGIN');
  const name = options.name?.trim() || pluginId;
  const escapeHtml = (value: string) =>
    value.replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char] ?? char);
  const json = (value: object) => JSON.stringify(value, null, 2) + '\n';
  const files = {
    'package.json': json({
      name: pluginId,
      private: true,
      type: 'module',
      scripts: { build: 'tsc --noEmit && vite build' },
      dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
      devDependencies: {
        '@types/react': '^18.3.18',
        '@types/react-dom': '^18.3.5',
        typescript: '^5.7.3',
        vite: '^6.4.0',
        'vite-plugin-singlefile': '^2.3.0',
      },
    }),
    'tsconfig.json': json({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        strict: true,
        skipLibCheck: true,
        noEmit: true,
      },
      include: ['app.tsx', 'bridge.ts'],
    }),
    'vite.config.ts':
      "import { defineConfig } from 'vite';\nimport { viteSingleFile } from 'vite-plugin-singlefile';\nexport default defineConfig({ plugins: [viteSingleFile()], build: { modulePreload: false } });\n",
    'index.html':
      '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      escapeHtml(name) +
      '</title><script src="' +
      SVG_BOARD_RUNTIME_PATH +
      '"></script></head><body><div id="root"></div><script type="module" src="/app.tsx"></script></body></html>\n',
    'bridge.ts': bridge
      .trimStart()
      .replace('__PROTOCOL__', MAKER_SVG_PLUGIN_PROTOCOL)
      .replace('__CAPABILITIES__', JSON.stringify(MAKER_SVG_HOST_CAPABILITIES)),
    'app.tsx': app.trimStart(),
    'style.css': theme.trimStart(),
    'README.md':
      '# ' +
      name +
      '\n\nRun npm install, then npm run build. Install dist/ with taptap-maker svg plugin push --dir dist --plugin-id ' +
      pluginId +
      ' and bind boards in the stage settings. The build contains one index.html and loads the official runtime from the Maker host.\n',
  };
  fs.mkdirSync(dir, { recursive: true });
  const root = fs.realpathSync(dir);
  if (fs.lstatSync(dir).isSymbolicLink())
    throw new SvgStoreError('脚手架目录不能是符号链接。', 400, 'UNSAFE_PATH');
  for (const file of Object.keys(files)) {
    const target = path.join(root, file);
    const existing = fs.lstatSync(target, { throwIfNoEntry: false });
    if (existing && (!options.force || !existing.isFile() || existing.isSymbolicLink())) {
      throw new SvgStoreError('脚手架目标已存在：' + target, 409, 'FILE_EXISTS');
    }
  }
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    if (!options.force) {
      fs.writeFileSync(target, content, { flag: 'wx' });
      continue;
    }
    const temporary = path.join(root, '.svg-plugin-' + randomUUID());
    fs.writeFileSync(temporary, content, { flag: 'wx' });
    try {
      fs.renameSync(temporary, target);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
  return { directory: root, pluginId, name, files: Object.keys(files) };
}
