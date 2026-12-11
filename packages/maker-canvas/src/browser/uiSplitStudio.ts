import { uiSplitArrivals, uiSplitGridSize, type CutBinding, type CutView } from './uiSplitView.js';
import type { UiBboxElement } from '../contracts/ui.js';

export const uiSplitStudioCss = ` :host{display:block;height:100%;font:13px/1.4 system-ui,sans-serif;color:var(--ink);--surface:var(--canvas-panel,#fff);--sub:var(--canvas-soft,#f5f7f6);--line:var(--canvas-line,#d8e0db);--ink:var(--canvas-text,#252e29);--muted:var(--canvas-muted,#64716a);--green:#00a99d;--step:#0f766e}:host-context([data-theme="dark"]){--line:#3d434a;--step:#67d9cb} *{box-sizing:border-box} h2,h3,p{margin:0} button,input{font:inherit} button{padding:6px 9px;border:1px solid var(--line);border-radius:6px;color:inherit;background:var(--surface);cursor:pointer} button:hover{border-color:var(--green)}button.on{background:var(--ink);color:var(--surface)}button:disabled{opacity:.45}img{display:block;width:100%;height:100%;object-fit:contain}.frame,.panel,.column{display:flex;flex-direction:column;min-height:0}.frame{height:100%;background:var(--surface);border-radius:12px;overflow:hidden}.bar,.tabs,.steps,.actions,.tools,.batch,.checksrow{display:flex;align-items:center;flex-wrap:wrap}.bar>*+*,.tabs>*+*,.actions>*+*,.tools>*+*,.batch>*+*,.checksrow>*+*{margin-left:6px}.steps>*+*{margin-left:14px}.column>*+*{margin-top:8px}.bar,.actions,.steps,.tools{padding:8px 10px}.bar b,.spacer{flex:1}.bar{font-size:12px}.bar h3{font-size:14px}.badge{padding:3px 6px;border-radius:12px;background:var(--sub);color:var(--ink);font-size:10px}.actions,.steps{border-top:1px solid var(--line)}.actions{justify-content:space-between}.frame{border:1px solid var(--line)}progress{width:70px;accent-color:var(--green)}input{accent-color:var(--green)}.checker{background-color:var(--surface);background-image:linear-gradient(45deg,var(--line) 25%,transparent 25%,transparent 75%,var(--line) 75%),linear-gradient(45deg,var(--line) 25%,transparent 25%,transparent 75%,var(--line) 75%);background-position:0 0,8px 8px;background-size:16px 16px}.light{background:#f6f6f6}.dark{background:#24272a}.stage{flex:1;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;border:1px solid var(--line);border-radius:8px}.frame>.stage{margin:0 8px}.imagebox{position:relative;flex:none}.layer,.textlayer,.ghost{position:absolute;padding:0;margin:0;border:0;border-radius:0;background:transparent}.layer:hover,.selected,.bounds .layer{outline:1.5px solid var(--green)}.layer.missing{border:1px dashed var(--muted);background:linear-gradient(115deg,var(--sub),transparent,var(--sub));opacity:.55}.layer.in-progress{border:1.5px dashed var(--green);background:rgba(0,169,157,0.12);animation:split-breathe 1.5s infinite}.textlayer{display:flex;align-items:center;line-height:1;white-space:nowrap;pointer-events:none;text-shadow:0 1px 2px #241400}.ghost{top:0;right:0;bottom:0;left:0;width:100%;height:100%;pointer-events:none}.sheet{position:fixed;top:0;right:0;bottom:0;left:0;z-index:90;display:grid;place-items:center;background:#17202245;backdrop-filter:blur(4px)}.panel{width:96vw;max-width:1320px;height:90vh;max-height:820px;background:var(--surface);border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:0 24px 64px #0f172a29}.head{padding:15px 18px 10px}.head small,.muted{color:var(--muted)}.head h2{font-size:20px}.head .tabs{margin-top:8px}.close{float:right}.steps{color:var(--step);font-size:11px;border-bottom:1px solid var(--line)}.body{min-height:0;flex:1;display:flex}.column{padding:12px;width:48%;overflow:auto}.column.left{width:52%;border-right:1px solid var(--line)}.scroll{overflow:auto;min-height:0;overscroll-behavior:contain}.grid{display:grid;grid-auto-rows:max-content;align-content:start;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:2px}.tile{min-width:0;padding:0;overflow:hidden;border-radius:9px;background:var(--sub);position:relative}.tile:hover{border-color:#94a3b8}.tile.selected{outline:2px solid var(--green);outline-offset:-2px}.thumb{height:96px;padding:6px;display:block}.caption{padding:3px;display:block;font-size:11px}.grid.compact{width:100%;height:100%;overflow:hidden;grid-template-columns:repeat(auto-fit,minmax(59px,1fr));align-content:start}.compact .thumb{height:54px}.compact .caption{font-size:9px}.note{padding:12px;background:var(--sub);border-radius:9px}.note p,.head p{font-size:12px;color:var(--muted);margin:5px 0 8px}.tools{padding:0;font-size:12px}.tools input[type=range]{width:80px}.stage>.single{max-width:86%;max-height:84%}.stage .switch{position:absolute;right:8px;top:8px}.logs{width:100%;padding:12px 18px}.batch{border-bottom:1px solid var(--line);padding:8px}.batch .batch-chat{margin-left:auto;flex-shrink:0}.batch img{width:54px;height:54px}.batch button img{width:35px;height:32px}.checksrow{border-bottom:1px solid var(--line);padding:6px}.previewtext{font-weight:600}.notice{font-size:12px;color:var(--muted)}button:focus,input:focus{outline:2px solid #64748b}button:focus:not(:focus-visible),input:focus:not(:focus-visible){outline:none}.tile.selected:focus{outline:2px solid var(--green)}@media(max-width:700px){.panel{width:98vw;height:95vh}.body{flex-direction:column}.column,.column.left{width:100%;height:50%}.head{padding:8px}.thumb{height:68px}}
.body.edit{display:grid;grid-template-columns:29fr 38fr 33fr;overflow:hidden}
.edit>.column{width:auto;height:auto;min-width:0;padding:12px;overflow:hidden}
.middle{border-right:1px solid var(--line)}.edit .tools{flex-wrap:wrap}.edit .tools button,.note button{padding:4px 7px;margin-bottom:3px}.edit .stage.single-stage{flex:0 1 250px;min-height:80px}.edit .note{margin-top:auto}.edit .grid{grid-template-columns:repeat(2,minmax(0,1fr))}.panel.wide .edit .grid{grid-template-columns:repeat(3,minmax(0,1fr))}
.caption{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tile .dimensions{display:block;font-size:10px;font-weight:normal;color:var(--muted)}.texttile{text-align:left;overflow-wrap:anywhere}.texttile.selected{border-color:var(--green)}.preview-meta{font-size:12px;color:var(--muted)}
.grid.compact{grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(48px,1fr);align-content:stretch;overflow:auto;padding:5px;gap:4px}.compact .tile{display:flex;flex-direction:column}.compact .thumb{width:100%;flex:1;min-height:0;height:auto;padding:2px}.compact .caption{align-self:center;padding:1px;line-height:1.1}.compact .dimensions{display:inline;font-size:8px;margin-left:3px}.thumb.missing{border:1px dashed var(--muted);background:var(--sub);opacity:.5}
.marker{position:absolute;z-index:2;border:2px solid var(--green);pointer-events:none}.marker span{position:absolute;left:0;bottom:0;background:#00796f;color:white;padding:1px 4px;font-size:10px;white-space:nowrap;border-radius:2px}.batch.highlight{box-shadow:inset 3px 0 var(--green);background:var(--sub)}.textlayer.hit{pointer-events:auto;cursor:pointer}.edit .layer.selected,.edit .textlayer.selected{outline:0}.detail-title{font-size:14px}.note button{margin:3px 4px 0 0}
.panel.narrow .body.edit{grid-template-columns:1fr 1fr;grid-template-rows:minmax(240px,1fr) auto;overflow:auto}.panel.narrow .edit>.detail{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:min-content;gap:4px}.panel.narrow .detail .stage{grid-row:1/5;height:140px;grid-column:1}.panel.narrow .detail>*{grid-column:2}.panel.narrow .detail .note{grid-column:1/-1}.panel.narrow .edit .thumb{height:60px}
@media(max-width:520px){.panel.narrow .body.edit{display:block}.panel.narrow .edit>.left{height:240px}.panel.narrow .edit>.middle{max-height:300px}.panel.narrow .edit>.detail{display:flex}.panel.narrow .detail .stage{min-height:130px}}

@keyframes split-breathe{0%,100%{opacity:.42}50%{opacity:.82}}@keyframes split-reveal{from{opacity:.6}to{opacity:1}}
@keyframes split-shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}
@keyframes split-spin{to{transform:rotate(360deg)}}
@keyframes split-pulse-ring{0%{transform:scale(0.92);box-shadow:0 0 0 0 rgba(0,169,157,0.5)}70%{transform:scale(1.06);box-shadow:0 0 0 5px rgba(0,169,157,0)}100%{transform:scale(0.92);box-shadow:0 0 0 0 rgba(0,169,157,0)}}

.stepper{display:flex;align-items:center;justify-content:center;width:100%;padding:10px 14px;box-sizing:border-box;border-bottom:1px solid var(--line);background:var(--sub);overflow-x:auto}
.step-node{display:flex;align-items:center;gap:6px;font-size:11px;white-space:nowrap;flex-shrink:0}
.step-dot{width:18px;height:18px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;flex-shrink:0}
.step-node.complete .step-dot{background:var(--green);color:#fff;box-shadow:0 1px 3px rgba(0,169,157,0.3)}
.step-node.complete .step-name{color:var(--ink);font-weight:600}
.step-node.current .step-dot{background:var(--surface);border:2px solid var(--green);color:var(--green);animation:split-pulse-ring 1.8s infinite}
.step-node.current .step-name{color:var(--green);font-weight:700}
.step-node.current .step-tag{padding:1px 5px;border-radius:10px;background:rgba(0,169,157,0.14);color:var(--green);font-size:9px;font-weight:600;margin-left:2px}
.step-node.pending .step-dot{background:var(--surface);border:2px solid var(--line);color:var(--muted)}
.step-node.pending .step-name{color:var(--muted)}
.step-line{flex:1;min-width:14px;max-width:44px;height:2px;background:var(--line);margin:0 6px;flex-shrink:1}
.step-line.complete{background:var(--green)}

.skeleton-stage{position:relative;width:100%;height:100%;display:flex;flex-direction:column;padding:10px;box-sizing:border-box;background:var(--surface)}
.skeleton-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;flex:1;min-height:0;grid-template-rows:repeat(3,minmax(0,1fr))}
.skeleton-tile{display:flex;flex-direction:column;border-radius:8px;background:var(--sub);overflow:hidden;padding:4px;gap:4px;border:1px solid var(--line)}
.skeleton-thumb{flex:1;min-height:0;border-radius:6px;background:linear-gradient(90deg,var(--line) 25%,rgba(0,169,157,0.18) 50%,var(--line) 75%);background-size:200% 100%;animation:split-shimmer 1.8s ease-in-out infinite}
.skeleton-bar{height:9px;border-radius:4px;background:linear-gradient(90deg,var(--line) 25%,rgba(0,169,157,0.14) 50%,var(--line) 75%);background-size:200% 100%;animation:split-shimmer 1.8s ease-in-out infinite;width:75%;margin:2px auto}
.skeleton-status-card{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:6;display:flex;align-items:center;padding:8px 14px;border-radius:20px;background:var(--surface);border:1px solid var(--green);box-shadow:0 8px 24px rgba(0,169,157,0.22);white-space:nowrap;font-size:12px;color:var(--ink);font-weight:600}
.spinner-ring{width:13px;height:13px;border:2px solid rgba(0,169,157,0.25);border-top-color:var(--green);border-radius:50%;animation:split-spin 0.8s linear infinite;flex-shrink:0}

:host{--tile:#fff;--tile-line:#e6eae8;--split:#f5f6f7;--empty:#eceff0;--check:rgba(15,23,42,.035)}
:host-context([data-theme="dark"]){--tile:#23272a;--tile-line:#3d434a;--split:#1a1d21;--empty:#30363a;--check:rgba(255,255,255,.04)}
.checker{background-color:var(--tile);background-image:linear-gradient(45deg,var(--check) 25%,transparent 25%,transparent 75%,var(--check) 75%),linear-gradient(45deg,var(--check) 25%,transparent 25%,transparent 75%,var(--check) 75%);background-size:20px 20px;background-position:0 0,10px 10px}
.split-stage{background:var(--split);padding:6px}.grid.compact{overflow:hidden;align-content:stretch;grid-auto-rows:unset}.tile{background:var(--tile);border-color:var(--tile-line)}.grid.compact .thumb{border-radius:4px;margin:2px;width:calc(100% - 4px)}.tile .placeholder,.skeleton-thumb,.skeleton-bar{background:var(--empty);border:0}.tile.in-progress .thumb{background:linear-gradient(100deg,var(--empty) 20%,rgba(0,169,157,.11) 50%,var(--empty) 80%);background-size:220% 100%;animation:split-shimmer 1.6s ease-in-out infinite}.pending-queue .caption{color:var(--muted)}.compact .more{align-items:center;justify-content:center;background:var(--tile);color:var(--step)}.more span{font-size:11px;margin-top:3px}.skeleton-tile{border:0;background:var(--tile)}.skeleton-stage{background:var(--split)}.skeleton-status-card{border-color:var(--line);box-shadow:0 3px 12px rgba(15,23,42,.1)}.skeleton-status-card .spinner-ring{margin-right:6px}.stage>.early-preview{width:100%;height:100%;object-fit:contain;opacity:.32}.batch.pair{flex-wrap:nowrap}.pair>*+*{margin-left:12px}.pair-slot{width:56px;height:56px;flex:0 0 56px;border-radius:8px;background:var(--sub);display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:11px;color:var(--muted)}.pair-slot img{width:100%;height:100%;object-fit:contain}.pair-label{font-weight:550}.edit .middle .tools{flex-wrap:nowrap}.edit .middle .tools button{font-size:11px;white-space:nowrap;padding:3px 5px;margin:0}.edit .middle .tools>*+*{margin-left:2px}.panel.narrow .edit .middle .tools{overflow-x:auto}.frame .actions{justify-content:flex-start}.frame .actions .meter{margin-left:auto}
.frame .missing,.batch.current .badge,.steps .current{animation:split-breathe 1.65s ease-in-out infinite}.fresh img{animation:split-reveal 280ms ease-out}.steps .pending{color:var(--muted)}.steps .current{font-weight:650}.batch.current{box-shadow:inset 3px 0 var(--green);background:var(--sub)}.meter{display:flex;align-items:center;font-variant-numeric:tabular-nums}.meter progress{margin-right:5px}
@media(prefers-reduced-motion:reduce){.frame .missing,.fresh img,.batch.current .badge,.steps .current,.skeleton-thumb,.skeleton-bar,.spinner-ring{animation:none}}
`;

export function createUiSplitStudio(o: {
  view: (g: any) => CutView | undefined;
  media: (p: string) => string;
  copy: (g: any, b: CutBinding) => unknown;
  host: any;
  current: () => any;
  openEditor: (id: string) => Promise<void>;
  error: (s: string) => void;
  refresh: () => Promise<void>;
}) {
  const states = new WeakMap<object, ReturnType<typeof initial>>();
  const reveals = new Map<string, Set<string>>();
  let modal: HTMLElement | undefined, active: any, world: HTMLElement | undefined;
  let paintedView: CutView | undefined,
    paintedStatus = '';
  let modalObserver: ResizeObserver | undefined;
  let canvasId: string | undefined;
  function initial() {
    return {
      tab: 'edit',
      selected: '',
      texts: true,
      grid: false,
      listText: false,
      bg: 'checker',
      batch: -1,
      pressed: false,
      ghost: false,
      opacity: 0.45,
      bounds: false,
      off: new Set<string>(),
    };
  }
  const el = (tag: string, cls = '', text = '') => {
    const e = document.createElement(tag);
    e.className = cls;
    e.textContent = text;
    return e;
  };
  function button(label: string, click: () => unknown, on = false) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.className = on ? 'on' : '';
    b.onpointerdown = (e) => e.stopPropagation();
    b.onclick = (e) => {
      e.stopPropagation();
      Promise.resolve()
        .then(click)
        .catch((e) => o.error(e.message));
    };
    return b;
  }
  function close() {
    modalObserver?.disconnect();
    modal?.remove();
    modal = undefined;
    active = undefined;
    window.removeEventListener('keydown', escape, true);
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    }
  }
  function refresh() {
    if (world) decorate(world, true);
  }
  function paint(g: any, root: ShadowRoot, dialog: boolean, role = g.uiSplit.role) {
    let s = states.get(g);
    if (!s) {
      s = initial();
      states.set(g, s);
    }
    const state = s,
      v = o.view(g),
      p = v?.progress,
      box = p?.bbox,
      elems = box?.elements || [],
      texts = box?.texts || [],
      done = p?.phase === 'done' && !p.error;
    const finishedBatches =
      p?.batches.filter((batch) => batch.result && v?.ready.has(batch.result.path)).length || 0;
    const arrivals = dialog ? new Set<string>() : uiSplitArrivals(reveals, g.uiSplit, role, v);
    const fresh = (path?: string) => (path && arrivals.has(path) ? ' fresh' : '');
    const batchFor = new Map<string, number>();
    p?.batches.forEach((batch, i) =>
      batch.slots.forEach((slot) => {
        if (slot.state === 'normal') batchFor.set(slot.elementId, i);
      })
    );
    const pendingBatch = p?.batches.findIndex((b) => !b.result || !v?.ready.has(b.result.path));
    const status =
      p?.phase === 'separate' && p.batches.length
        ? '分离中 ' + finishedBatches + '/' + p.batches.length + ' 批'
        : (g.uiSplit.phase || '等待对话开始') +
          (done || p?.phase === 'review' ? ' · ' + elems.length + ' 组件' : '');
    const waiting = (!p?.phase || p.phase === 'init') && !p?.error;
    const cutPath =
      box?.cutSource.path ||
      p?.artifacts.find((a) => a.key === 'text-free' || a.key === 'cut')?.path;
    function statusIsland() {
      const steps: Record<string, string> = {
        remove_text: '正在擦除界面文字…',
        recognize_elements: '正在识别 UI 元素…',
        recognize_text: '正在识别文字…',
      };
      const card = el('div', 'skeleton-status-card');
      const hint = waiting
        ? '请在对话中发送指令开始切分'
        : (!p?.error && steps[p?.phase || '']) || status;
      card.append(el('span', 'spinner-ring'), el('span', '', hint));
      return card;
    }
    const component = (id: string) => elems.find((e) => e.id === id);
    const bound = (e: UiBboxElement, stateName = 'normal') =>
      v?.previews.get((e.duplicateOf || e.id) + '-' + stateName);
    function readableImage(path?: string) {
      const url = path && (v?.ready.has(path) || path === g.uiSplit.sourcePath) && o.media(path);
      if (!url) return;
      const image = document.createElement('img');
      image.src = url;
      image.draggable = false;
      image.onerror = () => {
        const retry = button('预览不可用 · 重试', o.refresh);
        image.replaceWith(retry);
      };
      return image;
    }
    function img(path?: string) {
      return (
        readableImage(path) ||
        el('span', 'notice', path && v?.ready.has(path) ? '正在读取' : '等待素材')
      );
    }
    if (!state.selected && elems.length) state.selected = elems[0].id;
    function pick(id: string) {
      state.selected = id;
      state.pressed = false;
      state.tab = 'edit';
      state.listText = texts.some((t) => t.id === id);

      if (state.listText) state.texts = true;
      open(dialog ? active : g);
      modal?.shadowRoot?.querySelector('.middle .selected')?.scrollIntoView({ block: 'nearest' });
    }
    const item = component(state.selected) || elems[0];
    const txt = texts.find((t) => t.id === state.selected);
    const binding = item && bound(item, state.pressed ? 'pressed' : 'normal');
    const chat = () => o.host.openSpriteChat((dialog ? active : g).uiSplit.chatId);
    const download = () =>
      o.host.downloadUiSplit(g.uiSplit.name, g.uiSplit.sourcePath, {
        canvasId: o.current().id,
        groupId: g.id,
        title: o.current().title,
      });
    function act(label: string, fn: () => void, on = false) {
      return button(
        label,
        () => {
          fn();
          refresh();
        },
        on
      );
    }
    function textSwitch() {
      return act(
        '文字图层',
        () => {
          state.texts = !state.texts;
        },
        state.texts
      );
    }
    function assemble(stage: HTMLElement, output = false, interactive = false) {
      if (!box || !elems.length) {
        const preview = readableImage(cutPath) || readableImage(g.uiSplit.sourcePath);
        if (preview) {
          preview.className = 'early-preview';
          preview.onerror = () => preview.remove();
          stage.append(preview);
        }
        stage.append(statusIsland());
        return;
      }
      const surface = el('div', 'imagebox' + (output && state.bounds ? ' bounds' : ''));
      stage.append(surface);
      const labels: { node: HTMLElement; h: number }[] = [];
      function place(n: HTMLElement, r: number[]) {
        Object.assign(n.style, {
          left: (100 * r[0]) / box!.design.width + '%',
          top: (100 * r[1]) / box!.design.height + '%',
          width: (100 * r[2]) / box!.design.width + '%',
          height: (100 * r[3]) / box!.design.height + '%',
        });
        surface.append(n);
      }
      const ordered = elems.slice();
      const depth = (e: UiBboxElement): number => (e.parent ? 1 + depth(component(e.parent)!) : 0);
      ordered.sort(
        (a, b) => depth(a) - depth(b) || Number(b.type === 'panel') - Number(a.type === 'panel')
      );
      const marks: { bbox: number[]; label: string }[] = [];
      for (const e of ordered) {
        if (output && state.off.has(e.id)) continue;
        const b = bound(
          e,
          state.selected === e.id && state.pressed && dialog ? 'pressed' : 'normal'
        );
        const isCurrentBatch =
          p?.phase === 'separate' && batchFor.get(e.duplicateOf || e.id) === pendingBatch;
        const n = interactive ? button('', () => pick(e.id)) : el('div');
        n.className =
          'layer' +
          fresh(b?.path) +
          (!b ? (isCurrentBatch ? ' in-progress' : ' missing') : '') +
          (dialog && !output && state.selected === e.id ? ' selected' : '');
        n.dataset.element = e.id;
        n.title = e.name + (b ? ' · ' + b.width + '×' + b.height : ' · 待拼合');
        if (b) n.append(img(b.path));
        place(n, e.bbox);
        if (
          dialog &&
          !output &&
          !txt &&
          item &&
          (e.duplicateOf || e.id) === (item.duplicateOf || item.id)
        )
          marks.push({ bbox: e.bbox, label: e.name });
      }
      if (state.texts)
        for (const t of texts) {
          if (output && state.off.has(t.id)) continue;
          const n = el(
            'span',
            'textlayer' + (dialog && !output && state.selected === t.id ? ' selected' : ''),
            t.text
          );
          n.dataset.textId = t.id;
          if (dialog && interactive) {
            n.classList.add('hit');
            n.onclick = () => pick(t.id);
            n.title = t.text;
            if (state.selected === t.id) marks.push({ bbox: t.bbox, label: t.text });
          }
          const parent = t.parentId && component(t.parentId);
          if (parent && !bound(parent)) n.style.opacity = '0.45';
          n.style.color = t.color;
          n.style.fontWeight = t.bold ? '700' : '400';
          n.style.justifyContent =
            t.align === 'left' ? 'flex-start' : t.align === 'right' ? 'flex-end' : 'center';
          labels.push({ node: n, h: t.bbox[3] });
          place(n, t.bbox);
        }
      if (dialog) {
        const ghost = img(g.uiSplit.sourcePath);
        ghost.classList.add('ghost');
        ghost.style.opacity = String(state.ghost ? state.opacity : 0);
        surface.append(ghost);
        for (const mark of marks) {
          const n = el('div', 'marker');
          n.append(el('span', '', mark.label));
          place(n, mark.bbox);
        }
      }
      function size() {
        if (!stage.isConnected) return;
        const scale = Math.min(
          stage.clientWidth / box!.design.width,
          stage.clientHeight / box!.design.height
        );
        surface.style.width = box!.design.width * scale + 'px';
        surface.style.height = box!.design.height * scale + 'px';
        labels.forEach((l) => (l.node.style.fontSize = l.h * scale * 0.88 + 'px'));
      }

      requestAnimationFrame(size);
      stage.addEventListener('ui-split-resize', size);
    }

    function thumb(e: UiBboxElement) {
      const b = bound(e);
      const n = button('', () => pick(e.id));
      const current =
        p?.phase === 'separate' &&
        pendingBatch !== undefined &&
        batchFor.get(e.duplicateOf || e.id) === pendingBatch;
      n.className =
        'tile' +
        (dialog && state.selected === e.id ? ' selected' : '') +
        (!b ? (current ? ' in-progress' : ' pending-queue') : '');
      const pic = el('span', 'thumb ' + (b ? state.bg + fresh(b.path) : 'placeholder'));
      if (b) pic.append(img(b.path));
      const dimText = b ? b.width + '×' + b.height : current ? '生成中…' : '';
      const caption = el('span', 'caption', e.name);
      caption.append(el('small', 'dimensions', dimText + (bound(e, 'pressed') ? ' · 双态' : '')));
      n.dataset.item = e.id;
      n.append(pic, caption);
      n.title = e.name;
      return n;
    }
    function ghostControls(row: HTMLElement) {
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = state.ghost;
      check.onchange = () => {
        state.ghost = check.checked;
        refresh();
      };
      const label = el('label');
      label.append(check, '原稿叠影');
      const range = document.createElement('input');
      range.type = 'range';
      range.min = '0';
      range.max = '100';
      range.value = String(state.opacity * 100);
      range.setAttribute('aria-label', '原稿叠影透明度');
      range.oninput = () => {
        state.ghost = check.checked = true;
        state.opacity = Number(range.value) / 100;
        root
          .querySelectorAll<HTMLElement>('.ghost')
          .forEach((n) => (n.style.opacity = String(state.opacity)));
      };
      row.append(label, range);
    }
    const prior = root.querySelector('.scroll')?.scrollTop || 0;
    if (!dialog || !root.firstChild) {
      root.textContent = '';
      const css = document.createElement('style');
      css.textContent = uiSplitStudioCss;
      root.append(css);
    }
    const footer = el('div', 'actions');
    if (!dialog) {
      const frame = el('div', 'frame'),
        top = el('div', 'bar');
      const split = role === 'split',
        legacy = !role;
      top.append(
        el(
          'b',
          '',
          (split ? '拆分图' : legacy ? 'UI 切分' : '合成图') +
            (g.uiSplit.layout === 'group' ? '' : ' · ' + g.uiSplit.name)
        ),
        el('span', 'badge', waiting ? '待开始' : status)
      );
      if (legacy)
        top.append(
          act(state.grid ? '拼合界面' : '切图网格', () => {
            state.grid = !state.grid;
          })
        );
      if (texts.length)
        top.append(split ? el('small', 'muted', texts.length + ' 文字') : textSwitch());
      const stage = el(
        'div',
        split || (legacy && state.grid) ? 'stage split-stage' : 'stage checker'
      );
      if (split && !elems.length) {
        const skelContainer = el('div', 'skeleton-stage');
        const skelGrid = el('div', 'skeleton-grid');
        for (let i = 0; i < 9; i++) {
          const tile = el('div', 'skeleton-tile');
          tile.append(el('div', 'skeleton-thumb'), el('div', 'skeleton-bar'));
          skelGrid.append(tile);
        }
        skelContainer.append(skelGrid, statusIsland());
        stage.append(skelContainer);
      } else if (split || (legacy && state.grid)) {
        const grid = el('div', 'grid compact');
        const { columns, rows, visibleCount } = uiSplitGridSize(elems.length);
        grid.style.gridTemplateColumns = 'repeat(' + columns + ',minmax(0,1fr))';
        const compact = visibleCount < elems.length;
        const cards = elems.slice();
        if (compact && p?.phase === 'separate') {
          const priority = (e: UiBboxElement) => {
            const batch = batchFor.get(e.duplicateOf || e.id) ?? -1;
            if (batch === pendingBatch) return 0;
            return bound(e) ? 1 + (p.batches.length - batch) : p.batches.length + 3;
          };
          cards.sort((a, b) => priority(a) - priority(b));
        }
        const visible = cards.slice(0, visibleCount);
        grid.style.gridTemplateRows = 'repeat(' + rows + ',minmax(0,1fr))';
        visible.forEach((e) => grid.append(thumb(e)));
        if (compact) {
          const more = button('', () => {
            state.tab = 'edit';
            state.listText = false;
            open(g);
          });
          more.className = 'tile more';
          more.append(
            el('strong', '', '+' + (elems.length - visibleCount) + ' 个组件'),
            el('span', '', '查看全部')
          );
          grid.append(more);
        }
        stage.append(grid);
      } else assemble(stage, false, true);
      if (
        (g.uiSplit.layout === 'group' ? split : !split) &&
        p?.phase === 'separate' &&
        p.batches.length
      ) {
        const meter = document.createElement('progress');
        meter.max = p.batches.length;
        meter.value = finishedBatches;
        meter.title = status;
        const line = el('span', 'meter');
        line.append(meter, Math.round((100 * finishedBatches) / p.batches.length) + '%');
        footer.append(line);
      }
      if (g.uiSplit.layout === 'group' && split) {
        footer.append(
          button(
            elems.length ? '整理与返修' : '查看进度',
            () => {
              state.tab = elems.length ? 'edit' : 'logs';
              open(g);
            },
            true
          )
        );
      } else if (g.uiSplit.layout === 'group') {
        const editor = button(
          '打开 UI 编辑器',
          () => o.openEditor(g.id),
          done && Boolean(o.host.openUiSplitEditor)
        );
        editor.disabled = !done || !o.host.openUiSplitEditor;
        if (editor.disabled)
          editor.title = done ? '宿主未提供 UI 编辑器' : '对话确认后可打开 UI 编辑器';
        footer.prepend(editor);
        if (o.host.downloadUiSplit) {
          const zip = button('下载 ZIP', download);
          zip.disabled = !done;
          footer.append(zip);
        }
      } else {
        if (!g.uiSplit.layout && !split && done && o.host.openUiSplitEditor)
          footer.append(button('打开 UI 编辑器', () => o.openEditor(g.id), true));
        footer.append(
          button(
            split || p?.phase === 'review' || done ? '整理与返修' : '查看进度',
            () => {
              state.tab = split || p?.phase === 'review' || done ? 'edit' : 'logs';
              open(g);
            },
            split || !done
          )
        );
        if (g.uiSplit.chatId && o.host.openSpriteChat) footer.append(button('回到对话', chat));
        if (!g.uiSplit.layout && !split && done && o.host.downloadUiSplit)
          footer.append(button('下载 ZIP', download));
      }
      frame.append(top, stage, footer);
      root.append(frame);
      return;
    }
    paintedView = v;
    paintedStatus = statusKey(g);
    function renderStepper(p: any) {
      const stepper = el('div', 'stepper');
      const phases = [
        'remove_text',
        'recognize_elements',
        'recognize_text',
        'separate',
        'review',
        'done',
      ];
      const phaseIdx = phases.indexOf(p?.phase || '');
      const currentBatch =
        p?.batches?.filter((b: any) => b.result && v?.ready.has(b.result.path)).length || 0;
      const totalBatches = p?.batches?.length || 0;

      const stepDefs = [
        { label: '去文字', phase: 'remove_text' },
        { label: '识别元素', phase: 'recognize_elements' },
        { label: '识别文字', phase: 'recognize_text' },
        { label: '分批分离', phase: 'separate' },
        { label: '裁切拼合', phase: 'review' },
      ];

      stepDefs.forEach((step, i) => {
        const isDone = phaseIdx > i || (p?.phase === 'review' && i === 4) || p?.phase === 'done';
        const isCurrent =
          phaseIdx === i && p?.phase !== 'done' && (p?.phase !== 'review' || i === 4);

        if (i > 0) {
          const line = el(
            'div',
            'step-line' + (isDone || (isCurrent && phaseIdx >= i) ? ' complete' : '')
          );
          stepper.append(line);
        }

        const node = el(
          'div',
          'step-node ' + (isDone ? 'complete' : isCurrent ? 'current' : 'pending')
        );
        const dot = el('span', 'step-dot');
        if (isDone) {
          dot.textContent = '●';
        } else if (isCurrent) {
          dot.textContent = '◉';
        } else {
          dot.textContent = '○';
        }

        const name = el('span', 'step-name', step.label);
        node.append(dot, name);

        if (isCurrent && p?.phase !== 'done') {
          const tag = el('span', 'step-tag');
          if (step.phase === 'separate' && totalBatches > 0) {
            tag.textContent = currentBatch + '/' + totalBatches + ' 批';
          } else if (p?.phase === 'review') {
            tag.textContent = '待确认';
          } else {
            tag.textContent = '进行中';
          }
          node.append(tag);
        }
        stepper.append(node);
      });
      return stepper;
    }

    const shade = root.querySelector<HTMLElement>('.sheet') || el('div', 'sheet'),
      panel = shade.querySelector<HTMLElement>('.panel') || el('section', 'panel'),
      head = el('header', 'head'),
      tabs = el('div', 'tabs'),
      steps = renderStepper(p),
      body = el('div', 'body');
    const resize = () => {
      const w = panel.clientWidth;
      panel.classList.toggle('wide', w >= 1120);
      panel.classList.toggle('narrow', w < 860);
      panel
        .querySelectorAll('.stage')
        .forEach((n) => n.dispatchEvent(new Event('ui-split-resize')));
    };
    if (!panel.isConnected) {
      const observer = new ResizeObserver(resize);
      observer.observe(panel);
      modalObserver = observer;
    }
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    shade.onclick = (e) => {
      if (e.target === shade) close();
    };
    const x = button('×', close);
    x.className = 'close';
    x.setAttribute('aria-label', '关闭返修页');
    head.append(
      x,
      el('small', '', 'UI SPLIT STUDIO / 对话切分与返修'),
      el('h2', '', 'UI 切片整理与返修'),
      el(
        'p',
        '',
        g.uiSplit.sourcePath + (box ? ' · ' + box.design.width + '×' + box.design.height : '')
      ),
      tabs
    );
    [
      ['edit', '切片返修'],
      ['logs', '过程批次 (' + (p?.batches.length || 0) + ')'],
      ['output', '整理与输出'],
    ].forEach(([id, label]) =>
      tabs.append(
        act(
          label,
          () => {
            state.tab = id;
          },
          state.tab === id
        )
      )
    );
    const left = el('div', 'column left'),
      right = el('div', 'column'),
      tools = el('div', 'tools'),
      stage = el('div', 'stage ' + state.bg);
    if (state.tab === 'edit') {
      const grid = el('div', 'grid scroll');
      tools.append(
        act(
          '全部组件 / ' + elems.length,
          () => {
            state.listText = false;
            if (elems[0]) state.selected = elems[0].id;
          },
          !state.listText
        ),
        act(
          '文字图层 (' + texts.length + ')',
          () => {
            state.listText = true;
            if (texts[0]) {
              state.selected = texts[0].id;
              state.texts = true;
            }
          },
          state.listText
        ),
        el('span', 'spacer')
      );
      [
        ['checker', '棋盘格'],
        ['light', '浅底'],
        ['dark', '深底'],
      ].forEach(([v, l]) =>
        tools.append(
          act(
            l,
            () => {
              state.bg = v;
            },
            state.bg === v
          )
        )
      );
      body.classList.add('edit');
      right.classList.add('detail');
      if (state.listText)
        for (const t of texts) {
          const n = button(t.text, () => pick(t.id));
          n.className = 'texttile' + (t.id === state.selected ? ' selected' : '');
          n.dataset.item = t.id;
          grid.append(n);
        }
      else elems.forEach((e) => grid.append(thumb(e)));
      const middle = el('div', 'column middle');
      middle.append(tools, grid);
      const composite = el('div', 'stage checker'),
        bar = el('div', 'tools');
      bar.append(el('strong', '', '合成预览'), textSwitch());
      const ghostBar = el('div', 'tools');
      ghostControls(ghostBar);
      assemble(composite, false, true);
      left.append(bar, ghostBar, composite);
      const preview = el('div', 'detail-title', txt ? txt.text : item?.name || '等待识别');
      stage.classList.add('single-stage');
      if (txt && box) {
        const [x, y, w, h] = txt.bbox;
        preview.append(
          el(
            'div',
            'preview-meta',
            x +
              ', ' +
              y +
              ' · ' +
              w +
              '×' +
              h +
              ' · 约 ' +
              Math.round(h * 0.88) +
              ' px · ' +
              txt.color
          )
        );
        const crop = el('div');
        crop.style.cssText = 'position:relative;overflow:hidden';
        const original = img(g.uiSplit.sourcePath);
        original.style.cssText =
          'position:absolute;max-width:none;max-height:none;object-fit:fill;width:' +
          (100 * box.design.width) / w +
          '%;height:' +
          (100 * box.design.height) / h +
          '%;left:' +
          (-100 * x) / w +
          '%;top:' +
          (-100 * y) / h +
          '%';
        crop.append(original);
        stage.append(crop);
        const sizeCrop = () => {
          const k = Math.min((stage.clientWidth * 0.9) / w, (stage.clientHeight * 0.9) / h);
          crop.style.width = w * k + 'px';
          crop.style.height = h * k + 'px';
        };
        requestAnimationFrame(sizeCrop);
        stage.addEventListener('ui-split-resize', sizeCrop);
      } else if (binding) {
        stage.append(img(binding.path));
        preview.append(el('div', 'preview-meta', binding.width + '×' + binding.height + ' · PNG'));
      } else stage.append(el('span', 'notice', '等待组件'));
      const line = el('div', 'tools');
      if (!txt && item && bound(item, 'pressed'))
        line.append(
          act(
            '常态',
            () => {
              state.pressed = false;
            },
            !state.pressed
          ),
          act(
            '按下',
            () => {
              state.pressed = true;
            },
            state.pressed
          )
        );
      const list = state.listText ? texts : elems;
      const idx = Math.max(
        0,
        list.findIndex((e) => e.id === state.selected)
      );
      if (list.length)
        for (const [i, t] of [
          [-1, '上一个'],
          [1, '下一个'],
        ] as const)
          line.append(button(t, () => pick(list[(idx + i + list.length) % list.length].id)));
      line.append(el('small', 'muted', (list.length ? idx + 1 : 0) + ' / ' + list.length));
      const controls = el('div', 'tools');

      if (binding && !txt) {
        controls.append(button('复制为画布卡片', () => o.copy(active, binding)));
        if (o.host.addToChat)
          controls.append(
            button('加入对话', () => o.host.addToChat([{ nodeId: g.id, assetPath: binding.path }]))
          );
      }
      const batch =
        p?.batches.findIndex((b) =>
          b.slots.some(
            (slot) => slot.elementId === (txt ? txt.parentId : item?.duplicateOf || item?.id)
          )
        ) ?? -1;
      const note = el('div', 'note');
      note.append(
        el('strong', '', '返修当前组件'),
        el(
          'p',
          '',
          batch < 0
            ? '核对组件与文字图层，确认后整理输出。'
            : '来自批次 #' + (batch + 1) + ' · 如有变形或漏切，可回到原对话重做此批。'
        )
      );
      if (o.host.openSpriteChat && g.uiSplit.chatId)
        note.append(button('打开原对话返修此批', chat));
      if (batch >= 0)
        note.append(
          act('查看来源批次', () => {
            state.batch = batch;
            state.tab = 'logs';
          })
        );
      note.append(
        act('前往整理与输出', () => {
          state.tab = 'output';
        })
      );
      right.append(preview, stage, line, controls, note);
      body.append(left, middle, right);
    } else if (state.tab === 'logs') {
      const logs = el('div', 'logs scroll'),
        pair = el('div', 'batch pair');
      const slot = (path?: string) => {
        const cell = el('span', 'pair-slot', '待生成');
        const image = readableImage(path);
        if (image) {
          cell.textContent = '';
          image.onerror = () => {
            cell.textContent = '待生成';
          };
          cell.append(image);
        }
        return cell;
      };
      pair.append(
        slot(g.uiSplit.sourcePath),
        el('span', 'pair-label', '设计原稿 ↔ 去文字底图'),
        slot(cutPath)
      );
      logs.append(pair);
      p?.batches.forEach((b, i) => {
        const current =
          p.phase === 'separate' &&
          i === p.batches.findIndex((b) => !b.result || !v?.ready.has(b.result.path));
        const row = el(
          'div',
          'batch' + (state.batch === i ? ' highlight' : '') + (current ? ' current' : '')
        );
        row.append(
          el('b', '', '批次 #' + (i + 1)),
          el(
            'span',
            'badge',
            current ? '分离中' : b.result && v?.ready.has(b.result.path) ? '已分离' : '待分离'
          ),
          img(p.artifacts.find((a) => a.key === 'prelayout-' + i)?.path),
          el('span', '', '→'),
          img(b.result?.path)
        );
        for (const id of new Set(b.slots.map((s) => s.elementId))) {
          const e = component(id);
          if (e) {
            const thumb = button('', () => pick(id));
            thumb.title = e.name;
            thumb.append(img(bound(e)?.path));
            row.append(thumb);
          }
        }
        if (o.host.openSpriteChat && g.uiSplit.chatId) {
          const chatButton = button('打开原对话', chat);
          chatButton.className = 'batch-chat';
          row.append(chatButton);
        }
        logs.append(row);
      });
      body.append(logs);
    } else {
      tools.append(
        act(
          '显示切块边界',
          () => {
            state.bounds = !state.bounds;
          },
          state.bounds
        ),
        textSwitch()
      );
      ghostControls(tools);
      assemble(stage, true);
      left.append(tools, stage);
      const list = el('div', 'scroll');
      for (const e of [...elems, ...texts]) {
        const label = el('label', 'checksrow'),
          c = document.createElement('input');
        c.type = 'checkbox';
        c.checked = !state.off.has(e.id);
        c.onchange = () => {
          if (c.checked) state.off.delete(e.id);
          else state.off.add(e.id);
          refresh();
        };
        label.append(c, 'name' in e ? e.name : e.text);
        list.append(label);
      }
      right.append(el('b', '', '组件与文字 · 预览显隐'), list);
      if (o.host.downloadUiSplit) {
        const zip = button('下载 UI 资源包 (.zip)', download, true);
        zip.disabled = !done;
        right.append(zip);
      }
      body.append(left, right);
    }
    footer.append(
      el(
        'small',
        'spacer',
        '已同步到画布 · ' + elems.length + ' 个组件 / ' + texts.length + ' 层文字'
      )
    );
    if (o.host.openUiSplitEditor) {
      const edit = button('前往 UI 编辑器', () => o.openEditor(g.id));
      edit.disabled = !done;
      footer.append(edit);
    }
    footer.append(button('完成并返回画布', close, true));
    const existingHead = panel.querySelector<HTMLElement>('.head');
    if (existingHead) {
      const oldClose = existingHead.querySelector('.close');
      Array.from(existingHead.children).forEach((child) => {
        if (child !== oldClose) child.remove();
      });
      x.remove();
      existingHead.append(...Array.from(head.children));
      Array.from(panel.children).forEach((child) => {
        if (child !== existingHead) child.remove();
      });
      panel.append(steps, body, footer);
    } else {
      panel.append(head, steps, body, footer);
      shade.append(panel);
      root.append(shade);
    }
    const sc = root.querySelector('.scroll');
    if (sc) sc.scrollTop = prior;
    if (state.tab === 'logs' && state.batch >= 0)
      root.querySelector('.batch.highlight')?.scrollIntoView({ block: 'nearest' });
  }
  function statusKey(g: any) {
    return JSON.stringify([g.uiSplit.phase, g.uiSplit.chatId]);
  }
  function open(g: any) {
    active = g;
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'ui-split-studio';
      const root = modal.attachShadow({ mode: 'open' });
      root.addEventListener('focusout', () =>
        requestAnimationFrame(() => {
          if (world && modal?.shadowRoot === root) decorate(world);
        })
      );
      for (const key of ['keydown', 'pointerdown', 'wheel', 'touchstart', 'touchmove'])
        modal.addEventListener(key, (e) => e.stopPropagation());
      document.body.append(modal);
      window.addEventListener('keydown', escape, true);
    }
    paint(g, modal.shadowRoot!, true);
    modal.shadowRoot!.querySelector<HTMLButtonElement>('.close')?.focus({ preventScroll: true });
  }
  function decorate(w: HTMLElement, userChange = false) {
    world = w;
    const doc = o.current();
    if (modal && canvasId !== doc?.id) close();
    if (canvasId !== doc?.id) reveals.clear();
    canvasId = doc?.id;
    if (active && !doc?.nodes.includes(active)) {
      const next = doc?.nodes.find(
        (n: any) =>
          n.id === active.id &&
          n.uiSplit?.name === active.uiSplit.name &&
          n.uiSplit?.sourcePath === active.uiSplit.sourcePath
      );
      if (next) {
        const state = states.get(active);
        if (state) states.set(next, state);
        active = next;
      } else close();
    }
    for (const node of doc?.nodes || []) {
      const g = node.uiSplitRole
        ? doc.nodes.find((n: any) => n.id === node.sectionId && n.uiSplit?.layout === 'group')
        : node;
      if (
        !g?.uiSplit ||
        (!node.uiSplitRole &&
          (g.uiSplit.layout === 'group' || doc.nodes.some((n: any) => n.sectionId === g.id)))
      )
        continue;
      const card = w.querySelector<HTMLElement>('.card[data-id="' + CSS.escape(node.id) + '"]');
      if (!card) continue;
      let host = card.querySelector<HTMLElement>('.ui-split-result');
      if (!host) {
        host = el('div', 'ui-split-result');
        host.style.cssText =
          'position:absolute;top:0;right:0;bottom:0;left:0;z-index:2;pointer-events:auto';
        host.dataset.role = node.uiSplitRole || g.uiSplit.role || 'legacy';
        host.attachShadow({ mode: 'open' });
        host.ondblclick = (event) => {
          event.stopPropagation();
          const s = states.get(g);
          if (s) s.tab = 'edit';
          open(g);
        };
        card.append(host);
      }
      paint(g, host.shadowRoot!, false, node.uiSplitRole || g.uiSplit.role);
    }
    if (modal && active) {
      const root = modal.shadowRoot!;
      const changed = paintedView !== o.view(active) || paintedStatus !== statusKey(active);
      // A revision may arrive in the middle of a pointer drag. Keep its native
      // control alive and paint the latest revision on blur or navigation.
      if (
        userChange ||
        (changed && (!root.activeElement || root.activeElement.classList.contains('close')))
      )
        paint(active, root, true);
    }
  }
  return { decorate, open };
}
