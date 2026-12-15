import { uiSplitArrivals, uiSplitGridRank, type CutBinding, type CutView } from './uiSplitView.js';
import type { UiBboxElement } from '../contracts/ui.js';

export const uiSplitStudioCss = ` :host{display:block;height:100%;font:13px/1.4 system-ui,sans-serif;color:var(--ink);--surface:var(--canvas-panel,#fff);--sub:var(--canvas-soft,#f5f7f6);--line:var(--canvas-line,#d8e0db);--ink:var(--canvas-text,#252e29);--muted:var(--canvas-muted,#64716a);--green:#00a99d;--step:#0f766e}:host-context([data-theme="dark"]){--line:#3d434a;--step:#67d9cb} *{box-sizing:border-box} h2,h3,p{margin:0} button,input{font:inherit} button{padding:6px 9px;border:1px solid var(--line);border-radius:6px;color:inherit;background:var(--surface);cursor:pointer} button:hover{border-color:var(--green)}button.on{background:var(--ink);color:var(--surface)}button:disabled{opacity:.45}img{display:block;width:100%;height:100%;object-fit:contain}.frame,.panel,.column{display:flex;flex-direction:column;min-height:0}.frame{height:100%;background:var(--surface);border-radius:12px;overflow:hidden}.bar,.tabs,.actions,.tools,.batch,.checksrow{display:flex;align-items:center;flex-wrap:wrap}.bar>*+*,.tabs>*+*,.actions>*+*,.tools>*+*,.batch>*+*,.checksrow>*+*{margin-left:6px}.column>*+*{margin-top:8px}.bar,.actions,.tools{padding:8px 10px}.bar b,.spacer{flex:1}.bar{font-size:12px}.bar h3{font-size:14px}.badge{padding:3px 6px;border-radius:12px;background:var(--sub);color:var(--ink);font-size:10px}.actions{border-top:1px solid var(--line)}.actions{justify-content:space-between}.frame{border:1px solid var(--line)}progress{width:70px;accent-color:var(--green)}input{accent-color:var(--green)}.checker{background-color:var(--surface);background-image:linear-gradient(45deg,var(--line) 25%,transparent 25%,transparent 75%,var(--line) 75%),linear-gradient(45deg,var(--line) 25%,transparent 25%,transparent 75%,var(--line) 75%);background-position:0 0,8px 8px;background-size:16px 16px}.light{background:#f6f6f6}.dark{background:#24272a}.stage{flex:1;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;border:1px solid var(--line);border-radius:8px}.frame>.stage{margin:0 8px}.imagebox{position:relative;flex:none}.layer,.textlayer,.ghost{position:absolute;padding:0;margin:0;border:0;border-radius:0;background:transparent}.layer:hover,.selected,.bounds .layer{outline:1.5px solid var(--green)}.blueprint{position:absolute;top:0;right:0;bottom:0;left:0;width:100%;height:100%;pointer-events:none;opacity:.28;filter:saturate(.32) contrast(.96)}:host-context([data-theme="dark"]) .blueprint{opacity:.34}.layer.missing{border:0;background:transparent}.bounds .layer.missing:not(:hover):not(:focus):not(.selected){outline:0}.layer.in-progress{background:rgba(0,169,157,.14);box-shadow:inset 0 0 0 1px rgba(0,169,157,.45);animation:split-breathe 1.65s ease-in-out infinite}@media(prefers-reduced-motion:reduce){.layer.in-progress{animation:none}}.textlayer{display:flex;align-items:center;line-height:1;white-space:nowrap;pointer-events:none;text-shadow:0 1px 2px #241400}.ghost{top:0;right:0;bottom:0;left:0;width:100%;height:100%;pointer-events:none}.sheet{position:fixed;top:0;right:0;bottom:0;left:0;z-index:90;display:grid;place-items:center;background:#17202245;backdrop-filter:blur(4px)}.panel{width:96vw;max-width:1320px;height:90vh;max-height:820px;background:var(--surface);border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:0 24px 64px #0f172a29}.head{padding:15px 18px 10px}.head small,.muted{color:var(--muted)}.head h2{font-size:20px}.head .tabs{margin-top:8px}.close{float:right}.body{min-height:0;flex:1;display:flex}.column{padding:12px;width:48%;overflow:auto}.column.left{width:52%;border-right:1px solid var(--line)}.scroll{overflow:auto;min-height:0;overscroll-behavior:contain}.grid{display:grid;grid-auto-rows:max-content;align-content:start;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:2px}.tile{min-width:0;padding:0;overflow:hidden;border-radius:9px;background:var(--sub);position:relative}.tile:hover{border-color:#94a3b8}.tile.selected{outline:2px solid var(--green);outline-offset:-2px}.thumb{height:96px;padding:6px;display:block}.caption{padding:3px;display:block;font-size:11px}.grid.compact{width:100%;height:100%;overflow:hidden;grid-template-columns:repeat(auto-fit,minmax(59px,1fr));align-content:start}.compact .thumb{height:54px}.compact .caption{font-size:9px}.note{padding:12px;background:var(--sub);border-radius:9px}.note p,.head p{font-size:12px;color:var(--muted);margin:5px 0 8px}.tools{padding:0;font-size:12px}.tools input[type=range]{width:80px}.stage>.single{max-width:86%;max-height:84%}.stage .switch{position:absolute;right:8px;top:8px}.logs{width:100%;padding:12px 18px}.batch{border-bottom:1px solid var(--line);padding:8px}.batch .batch-chat{margin-left:auto;flex-shrink:0}.batch img{width:54px;height:54px}.batch button img{width:35px;height:32px}.checksrow{border-bottom:1px solid var(--line);padding:6px}.previewtext{font-weight:600}.notice{font-size:12px;color:var(--muted)}button:focus,input:focus{outline:2px solid #64748b}button:focus:not(:focus-visible),input:focus:not(:focus-visible){outline:none}.tile.selected:focus{outline:2px solid var(--green)}@media(max-width:700px){.panel{width:98vw;height:95vh}.body{flex-direction:column}.column,.column.left{width:100%;height:50%}.head{padding:8px}.thumb{height:68px}}
.caption{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tile .dimensions{display:block;font-size:10px;font-weight:normal;color:var(--muted)}
.texttile{text-align:left;overflow-wrap:anywhere}
.texttile.selected{border-color:var(--green)}
.grid.compact{grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-rows:minmax(48px,1fr);align-content:stretch;overflow:auto;padding:5px;gap:4px}
.compact .tile{display:flex;flex-direction:column}
.compact .thumb{width:100%;flex:1;min-height:0;height:auto;padding:2px}
.compact .caption{align-self:center;padding:1px;line-height:1.1}
.compact .dimensions{display:inline;font-size:8px;margin-left:3px}
.thumb.missing{border:1px dashed var(--muted);background:var(--sub);opacity:.5}
.marker{position:absolute;z-index:2;border:2px solid var(--green);pointer-events:none}
.marker span{position:absolute;left:0;bottom:0;background:#00796f;color:white;padding:1px 4px;font-size:10px;white-space:nowrap;border-radius:2px}
.textlayer.hit{pointer-events:auto;cursor:pointer}
.edit .layer.selected,.edit .textlayer.selected{outline:0}
@keyframes split-breathe{0%,100%{opacity:.42}50%{opacity:.82}}@keyframes split-reveal{from{opacity:.6}to{opacity:1}}
@keyframes split-shimmer{0%{background-position:-200% 0}100%{background-position:200% 0}}
@keyframes split-spin{to{transform:rotate(360deg)}}
/* The only animated connector is the one entering the running step. */
.stepper{--passed:#566760;--active:#00776d;--dot:#00a99d;--review:#9a6700;--error:#b91c1c;--pending:#8a9891;--wire:#dce6e1;--wired:#b8dcd4;--beam:#00776d;--track:rgba(0,169,157,.22);--halo-opacity:.62;display:flex;align-items:center;justify-content:flex-start;flex:none;height:36px;margin:0;padding:0 18px;list-style:none;border-top:1px solid var(--line);border-bottom:1px solid var(--line);background:var(--surface);font-size:12px;line-height:18px;white-space:nowrap}
:host-context([data-theme="dark"]) .stepper{--passed:#aebdb6;--active:#2dd4bf;--dot:#2dd4bf;--review:#e4bd70;--error:#ff8e97;--pending:#72807a;--wire:#2e3836;--wired:#26544c;--beam:#99f6e4;--track:rgba(45,212,191,.22);--halo-opacity:.48}
.step-node{display:flex;align-items:center;flex:none;color:var(--pending);font-weight:400}
.step-node[data-state=done]{color:var(--passed)}.step-node[data-state=running]{color:var(--active);font-weight:650}.step-node[data-state=review]{color:var(--review);font-weight:600}.step-node[data-state=error]{color:var(--error);font-weight:650}
.step-icon{position:relative;display:flex;align-items:center;justify-content:center;width:12px;height:12px;margin-right:6px;flex:none}.step-icon svg{width:10px;height:10px}
.step-icon::before,.step-icon::after{position:absolute;border-radius:50%;box-sizing:border-box}
.step-node[data-state=pending] .step-icon::before{content:"";top:3px;left:3px;width:6px;height:6px;border:1.5px solid currentColor}
.step-node[data-state=running] .step-icon::before,.step-node[data-state=running] .step-icon::after{content:"";top:2.5px;left:2.5px;width:7px;height:7px;background:var(--dot)}
.step-node[data-state=running] .step-icon::before{animation:step-core 1600ms ease-in-out infinite}.step-node[data-state=running] .step-icon::after{animation:step-halo 1600ms cubic-bezier(.22,1,.36,1) infinite}
.step-node.has-batch-count{min-width:112px}.step-suffix{font-variant-numeric:tabular-nums;font-weight:400}.step-suffix:not(:empty){margin-left:4px}
.step-link{position:relative;overflow:hidden;flex:none;width:22px;height:1.5px;margin:0 10px;border-radius:999px;background:var(--wire)}.step-link[data-link=done]{background:var(--wired)}
.step-link[data-link=leading]{width:36px;height:2px;background:var(--track)}.step-link[data-link=leading]::after{content:"";position:absolute;top:0;left:0;width:22px;height:2px;border-radius:999px;background:linear-gradient(90deg,transparent,var(--dot) 45%,var(--beam) 55%,transparent);animation:step-flow 1500ms ease-in-out infinite}
@keyframes step-core{0%,100%{transform:scale(1)}50%{transform:scale(1.08)}}
@keyframes step-halo{from{transform:scale(.95);opacity:var(--halo-opacity)}to{transform:scale(2.35);opacity:0}}
@keyframes step-flow{0%{transform:translateX(-22px);opacity:0}50%{opacity:1}100%{transform:translateX(36px);opacity:0}}
@media(prefers-reduced-motion:reduce){.stepper .step-node .step-icon::before{animation:none}.stepper .step-node .step-icon::after,.stepper .step-link::after{animation:none;display:none}}
.step-summary{display:none}.panel.compact-head .step-node,.panel.compact-head .step-link{display:none}.panel.compact-head .step-summary{display:flex;align-items:center;justify-content:space-between;width:100%;font-variant-numeric:tabular-nums;color:var(--muted)}.step-summary strong{font-weight:600}.step-summary[data-state=running] strong{color:var(--active)}.step-summary[data-state=review] strong{color:var(--review)}.step-summary[data-state=error] strong{color:var(--error)}
@media(max-width:700px){.stepper{padding:0 8px}.step-link{margin:0 3px}}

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
.split-stage{background:var(--split);padding:6px}.grid.compact{overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;align-content:start;grid-auto-rows:max-content;grid-gap:5px;padding:4px}.tile{background:var(--tile);border-color:var(--tile-line)}.grid.compact .thumb{flex:none;height:92px;min-height:84px;border-radius:4px;margin:2px;width:calc(100% - 4px)}.tile .placeholder,.skeleton-thumb,.skeleton-bar{background:var(--empty);border:0}.generating-preview,.tile.in-progress .thumb{display:flex;align-items:center;justify-content:center}.tile.in-progress .spinner-ring{width:18px;height:18px}.generating-preview{flex-direction:column;color:var(--muted);font-size:12px}.generating-preview .spinner-ring{width:22px;height:22px;margin-bottom:8px}.tile.in-progress .thumb{background:linear-gradient(100deg,var(--empty) 20%,rgba(0,169,157,.11) 50%,var(--empty) 80%);background-size:220% 100%;animation:split-shimmer 1.6s ease-in-out infinite}.pending-queue .caption{color:var(--muted)}.compact .more{align-items:center;justify-content:center;background:var(--tile);color:var(--step)}.more span{font-size:11px;margin-top:3px}.skeleton-tile{border:0;background:var(--tile)}.skeleton-stage{background:var(--split)}.skeleton-status-card{border-color:var(--line);box-shadow:0 3px 12px rgba(15,23,42,.1)}.skeleton-status-card .spinner-ring{margin-right:6px}.stage>.early-preview{width:100%;height:100%;object-fit:contain;opacity:.32}.batch.pair{flex-wrap:nowrap}.pair>*+*{margin-left:12px}.pair-slot{width:56px;height:56px;flex:0 0 56px;border-radius:8px;background:var(--sub);display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:11px;color:var(--muted)}.pair-slot img{width:100%;height:100%;object-fit:contain}.pair-label{font-weight:550}.edit .middle .tools{flex-wrap:nowrap}.edit .middle .tools button{font-size:11px;white-space:nowrap;padding:3px 5px;margin:0}.edit .middle .tools>*+*{margin-left:2px}.panel.narrow .edit .middle .tools{overflow-x:auto}.frame .actions{justify-content:flex-start}.frame .actions .meter{margin-left:auto}
.batch.current .badge{animation:split-breathe 1.65s ease-in-out infinite}.fresh img{animation:split-reveal 280ms ease-out}.batch.current{box-shadow:inset 3px 0 var(--green);background:var(--sub)}.meter{display:flex;align-items:center;font-variant-numeric:tabular-nums}.meter progress{margin-right:5px}
@media(prefers-reduced-motion:reduce){.frame .missing,.fresh img,.batch.current .badge,.skeleton-thumb,.skeleton-bar,.spinner-ring{animation:none}}
/* Studio chrome and inspection layouts. The canvas cards share only the media primitives. */
.panel{--pad:12px;--segment:var(--sub);--active-tab:var(--surface)}.panel button{line-height:1.35}.bar .chip{padding:3px 6px;font-size:11px;white-space:nowrap}.panel button.on,.chip.on{color:var(--step);border-color:rgba(0,169,157,.32);background:rgba(0,169,157,.12)}
.panel .head{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(32px,1fr);align-items:center;height:48px;flex:none;padding:0 14px;border-bottom:1px solid var(--line)}.identity{display:flex;align-items:baseline;min-width:0}.filename,.detail-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.filename{font-size:15px;font-weight:600}.identity small{margin-left:8px;white-space:nowrap}.panel .head .tabs{margin:0;flex-wrap:nowrap}.head .close{justify-self:end;width:32px;height:32px;border:0;background:transparent;color:var(--muted);font-size:20px}.segmented,.chips,.swatches,.ghost-tools,.item-nav,.delivery,.footer-status,.batch-head,.batch-content,.sheets,.batch-items{display:flex;align-items:center}.segmented{padding:2px;background:var(--segment);border-radius:7px;white-space:nowrap}.segmented button{border:1px solid transparent;background:transparent;padding:4px 9px;font-size:12px;color:var(--muted);margin:0}.panel .segmented button.on{color:var(--ink);background:var(--active-tab);border-color:var(--line);box-shadow:0 1px 3px rgba(0,0,0,.09)}
.panel .stepper{height:32px;border-top:0}.stepper[hidden]{display:none}.body.edit{display:grid;grid-template-columns:minmax(0,34fr) minmax(0,40fr) minmax(0,26fr);overflow:hidden}.body.edit.landscape{grid-template-columns:minmax(0,56fr) minmax(0,44fr)}.body.edit>*,.preview-column,.middle,.detail{min-width:0;min-height:0}.preview-column,.middle,.detail{display:flex;flex-direction:column;padding:0 var(--pad) var(--pad)}.middle,.body.edit>.detail{border-left:1px solid var(--line)}.strip{height:32px;flex:none;display:flex;align-items:center;justify-content:space-between;white-space:nowrap;margin:5px 0}.strip button{font-size:11px;padding:3px 6px}.chips>*+*,.swatches>*+*,.ghost-tools>*+*,.delivery>*+*{margin-left:4px}.ghost-tools{min-width:0}.ghost-tools button{border:0;background:transparent;color:var(--muted);padding:2px}.ghost-tools input{min-width:26px;width:58px;margin-top:0;margin-bottom:0}.opacity-value{min-width:26px;color:var(--muted);font:11px/1.2 system-ui;font-variant-numeric:tabular-nums;text-align:right}
.strip .swatch{width:18px;height:18px;padding:0;border-radius:5px}.panel .swatch.on{outline:2px solid var(--green);outline-offset:1px}.swatches .checker,.panel .swatches .checker.on{background-color:var(--tile);background-image:linear-gradient(45deg,var(--line) 25%,transparent 25%,transparent 75%,var(--line) 75%),linear-gradient(45deg,var(--line) 25%,transparent 25%,transparent 75%,var(--line) 75%);background-size:8px 8px;background-position:0 0,4px 4px}.light,.panel .swatches .light.on{background:#f3f4f6}.dark,.panel .swatches .dark.on{background:#24272a}
.edit .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-gap:7px;align-content:start;padding:2px;flex:1}.panel.wide .edit .grid{grid-template-columns:repeat(3,minmax(0,1fr))}.middle .thumb{height:84px}.middle .caption{text-align:center;line-height:1.4}.detail{padding-top:12px}.detail-title{font-size:14px;min-width:0}.inspector-info{min-width:0}.inspector-heading{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap}.preview-meta{font-size:11px;color:var(--muted);margin-top:5px;overflow-wrap:anywhere}.item-nav{font-variant-numeric:tabular-nums;color:var(--muted)}.item-nav button{background:transparent;border:0;font-size:19px;padding:0 5px}.origin{border:0;color:var(--step);background:var(--sub);margin-left:4px;padding:2px 5px;font-size:11px;white-space:nowrap}.single-stage{flex:none;height:180px;margin-bottom:10px}.single-stage>img{padding:8px}.variants{position:absolute;right:5px;top:5px}.variants button{font-size:10px;padding:2px 5px}.item-actions{display:flex;flex-wrap:wrap;margin-top:10px}.item-actions button{padding:5px 8px;font-size:12px;margin:2px}.landscape .detail{flex:none;height:196px;display:grid;grid-template-columns:minmax(120px,280px) minmax(120px,1fr) auto;align-items:center;grid-column-gap:10px;padding:12px 8px;margin-top:12px;border-top:1px solid var(--line);background:var(--sub);border-radius:8px}.landscape .single-stage{height:164px;margin:0}.landscape .item-actions{flex-direction:column;margin:0}.landscape .inspector-heading{align-items:flex-start;flex-direction:column}.landscape .item-nav{margin-top:3px}.landscape .composite{flex:1;min-height:0}.stage.composite{border-color:var(--line)}
.studio-footer{height:48px;flex:none;display:flex;justify-content:space-between;align-items:center;padding:0 14px;border-top:1px solid var(--line)}.footer-status{font-size:12px;color:var(--muted)}.chat-link{border:0;background:transparent;color:var(--step);margin-left:8px;padding:2px 0}.panel .primary{background:var(--ink);color:var(--surface);border-color:var(--ink);font-weight:600}.delivery button:disabled{opacity:.4}.compact .caption{flex-shrink:0;padding:2px 4px 3px;line-height:1.2;max-width:100%}
.logs{width:100%;padding:12px 16px}.pair{display:flex;align-items:center;background:var(--sub);border-radius:9px;padding:6px 12px;flex-wrap:wrap;margin-bottom:10px}.pair>*+*{margin-left:8px}.pair .pair-slot{width:44px;height:44px;flex:none}.pair-slot img{object-fit:contain}.batch-count{margin-left:auto;color:var(--muted);white-space:nowrap}.batch-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-gap:8px;align-items:start}.panel.one-batch .batch-grid{grid-template-columns:minmax(0,1fr)}.batch{display:block;border:1px solid var(--line);border-radius:9px;padding:10px;min-width:0;background:var(--surface)}.batch.flagged{--inspection:#b45309;box-shadow:inset 3px 0 var(--inspection)}:host-context(.dark) .batch.flagged,:host-context([data-theme=dark]) .batch.flagged{--inspection:#fbbf24}.batch-state.issue{color:var(--inspection);background:rgba(217,144,42,.12);border-radius:5px;padding:2px 6px}.batch-state.issue::before{display:none}.batch-head .redo{margin-left:8px;padding:2px 7px;font-size:11px;white-space:nowrap}.flagged .redo{color:var(--inspection);border-color:rgba(199,124,22,.45)}.batch .inspection{margin:7px 0 0;color:var(--inspection);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.head .tabs.segmented{position:relative;display:inline-grid;grid-template-columns:repeat(2,minmax(0,1fr))}.head .tabs.segmented::before{content:"";position:absolute;top:3px;bottom:3px;left:3px;width:calc(50% - 3px);border-radius:6px;background:var(--surface);box-shadow:0 1px 4px #0002;transition:transform 360ms cubic-bezier(.32,1.46,.58,1);pointer-events:none}.head .tabs[data-tab=logs]::before{transform:translateX(100%)}.head .tabs.segmented button{position:relative;background:transparent;margin:0}.head .tabs.segmented button.on{background:transparent;box-shadow:none}@media(prefers-reduced-motion:reduce){.head .tabs.segmented::before{transition:none}}.studio-toast{position:absolute;left:50%;bottom:52px;transform:translateX(-50%);padding:7px 12px;border-radius:8px;background:var(--surface);border:1px solid var(--line);box-shadow:0 2px 10px #0002;white-space:nowrap;z-index:2}.batch.highlight{outline:2px solid var(--green);outline-offset:-2px}.batch.current{box-shadow:inset 2px 0 var(--green);background:var(--surface)}.batch>.batch-content{margin:8px 0 0}.batch-state{color:var(--muted);margin-left:8px;font-size:11px}.batch-state::before{content:"";display:inline-block;width:5px;height:5px;background:var(--line);border-radius:50%;vertical-align:middle;margin-right:4px}.batch-state.working::before{background:var(--green)}.batch-state.ready::before{background:#719b88}.sheets{flex:none;border-right:1px solid var(--line);padding-right:8px;margin-right:8px}.sheets .pair-slot{width:64px;height:64px;flex:none}.sheets>*+*{margin-left:4px}.batch .pair-slot img,.batch .batch-thumb img{width:100%;height:100%;object-fit:contain}.batch-items{flex-wrap:wrap;min-width:0}.batch.queued{padding:6px 10px}.batch.queued>.batch-content{margin-top:3px}.batch-tags{flex-wrap:nowrap;overflow:hidden}.batch-tags .pill{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.batch-tags .more-count{flex:none;color:var(--step)}.batch-slices{max-height:140px;overflow-y:auto;overscroll-behavior:contain;align-content:flex-start}.batch .batch-thumb{cursor:zoom-in}.logs{display:flex;flex-direction:column}.batch-grid,.pair{flex:none}.planning{position:relative;display:flex;align-items:center;align-self:center;margin:auto;padding:16px 20px;border-radius:12px;border:1px solid var(--line);background:var(--surface);overflow:hidden}.planning .spinner-ring{margin-right:12px}.planning small{display:block;margin-top:5px;color:var(--muted)}.planning::after{content:"";position:absolute;bottom:0;left:0;right:0;height:2px;background:linear-gradient(90deg,transparent,rgba(0,169,157,.26),transparent);background-size:200% 100%;animation:split-shimmer 2.8s ease-in-out infinite}.lightbox-bar button.inspect-link{color:#a6e3d7;background:transparent;border:0}.batch-state.working::before{box-sizing:border-box;width:11px;height:11px;border:1.5px solid rgba(0,169,157,.22);border-top-color:var(--step);background:transparent;animation:split-spin .8s linear infinite}@media(prefers-reduced-motion:reduce){.planning::after,.batch-state.working::before,.spinner-ring{animation:none}}.batch-items .batch-thumb{flex:none;width:68px;height:68px;padding:2px;margin:1px 2px}.pill{background:var(--sub);color:var(--muted);border-radius:5px;padding:3px 6px;margin:2px;font-size:11px;overflow-wrap:anywhere}.batch.current .sheets .pair-slot:last-child:empty{background:linear-gradient(100deg,var(--sub),rgba(0,169,157,.14),var(--sub));background-size:200% 100%;animation:split-shimmer 1.6s ease-in-out infinite}@media(prefers-reduced-motion:reduce){.batch.current .sheets .pair-slot:last-child:empty{animation:none}}
.panel.narrow .body.edit{display:flex;flex-direction:column;overflow:auto}.panel.narrow .preview-column,.panel.narrow .middle,.panel.narrow .detail{flex:none;border-left:0}.panel.narrow .composite{height:260px;flex:none}.panel.narrow .middle{height:360px}.panel.narrow .detail{padding:10px}.panel.compact-head .head{padding:0 6px}.panel.compact-head .identity small{display:none}.panel.compact-head .studio-footer{padding:0 6px}.compact-head .footer-status{display:block;font-size:10px}.compact-head .chat-link{display:block;margin:0}.compact-head .landscape .detail{grid-template-columns:minmax(65px,1fr) minmax(0,1fr) auto;grid-column-gap:4px}.compact-head .delivery button{font-size:11px;padding:4px}.compact-head .strip button{font-size:10px}
.zoom-target{position:relative;display:block;width:100%;height:100%;padding:0;border:0;background:transparent;cursor:zoom-in;overflow:hidden}.single-stage>.zoom-target{padding:8px}.zoom-target::after{content:'';position:absolute;right:5px;bottom:5px;width:20px;height:20px;border-radius:5px;background:#26312edb url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='15' height='15' viewBox='0 0 20 20' fill='none' stroke='white' stroke-width='1.6'%3E%3Ccircle cx='8' cy='8' r='5'/%3E%3Cpath d='m12 12 5 5M5.5 8h5M8 5.5v5'/%3E%3C/svg%3E") center no-repeat;opacity:0;pointer-events:none}.zoom-target:hover::after,.zoom-target:focus::after{opacity:1}
.lightbox{position:fixed;top:0;right:0;bottom:0;left:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;padding:0;color:#f4f7f6;background:rgba(12,16,20,.78);backdrop-filter:blur(6px);z-index:120}.lightbox::backdrop{background:transparent}.lightbox[open]{display:flex;align-items:center;justify-content:center;flex-direction:column}.lightbox-stage{max-width:88vw;max-height:78vh;overflow:auto;overscroll-behavior:contain;box-shadow:0 8px 34px #0004}.lightbox-photo{display:block;height:auto;max-width:88vw;max-height:78vh;cursor:zoom-in}.lightbox.original .lightbox-photo{width:auto!important;max-width:none;max-height:none;cursor:zoom-out}.lightbox button{color:inherit;background:transparent;border:1px solid transparent;border-radius:6px}.lightbox button:hover,.lightbox button:focus{border-color:#89bdb6}.lightbox .on{background:#46524e;color:white}.lightbox-close{position:absolute;top:12px;right:14px;width:34px;height:34px;font-size:21px}.lightbox .lightbox-close,.lightbox-bar{background:#202825f2}.lightbox-bar{position:absolute;bottom:2vh;max-width:96%;padding:5px 10px;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;border:1px solid #ffffff24;border-radius:16px;box-shadow:0 3px 12px #0003}.lightbox-bar>*+*{margin-left:8px}.lightbox-label{font-size:12px;max-width:36vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lightbox .swatch{width:18px;height:18px;padding:0;border:1px solid #ffffff42;border-radius:4px}.lightbox .swatch.on{outline:2px solid #2dd4bf;outline-offset:1px}.lightbox .swatch.light{background:#f3f4f6}.lightbox .swatch.dark{background:#24272a}.lightbox .swatch.checker{background-color:#aaa;background-image:linear-gradient(45deg,#ddd 25%,transparent 25%,transparent 75%,#ddd 75%),linear-gradient(45deg,#ddd 25%,transparent 25%,transparent 75%,#ddd 75%);background-position:0 0,4px 4px;background-size:8px 8px}.lightbox .segmented{background:#171e1b}.lightbox .segmented button.on{background:#41534d;color:#fff}.lightbox-bar button{padding:3px 7px;font-size:12px}.lightbox .swatches button{padding:0}.lightbox-stage.checker{background-color:var(--tile)}


`;

export function uiSplitSteps(phase?: string, error?: string) {
  const phases = ['remove_text', 'recognize_elements', 'recognize_text', 'separate', 'review'];
  const labels = ['去文字', '识别元素', '识别文字', '分批分离', '裁切拼合'];
  const index = phase === 'done' ? phases.length - 1 : phases.indexOf(phase || '');
  const current = error ? Math.max(0, index) : index;
  return phases.map((key, i) => {
    let state = 'pending';
    if (i < current) state = 'done';
    if (i === current) {
      if (error) state = 'error';
      else if (phase === 'done') state = 'done';
      else state = phase === 'review' ? 'review' : 'running';
    }
    const link = state === 'running' ? 'leading' : state === 'pending' ? 'pending' : 'done';
    return { phase: key, label: labels[i], state, link: i > 0 ? link : undefined };
  });
}

/** Keep the active icon and connector attached across manifest revisions. */
export function updateUiSplitStepper(list: HTMLOListElement, view?: CutView) {
  const p = view?.progress;
  list.hidden = p?.phase === 'done' && !p.error;
  const steps = uiSplitSteps(p?.phase, p?.error);
  const labels = { review: '待对话确认', error: '失败', done: '已完成' };
  const iconPaths: Record<string, string> = {
    done: 'M2.2 6.2L4.8 8.8L9.8 3.4',
    review: 'M4.2 3v6M7.8 3v6',
    error: 'M6 2.8v4M6 9.2v.1',
  };
  if (!list.firstChild) {
    list.className = 'stepper';
    list.setAttribute('aria-label', '切分进度');
    for (const step of steps) {
      if (step.link) {
        const line = document.createElement('li');
        line.className = 'step-link';
        line.setAttribute('aria-hidden', 'true');
        list.append(line);
      }
      const node = document.createElement('li');
      node.className = 'step-node';
      node.dataset.phase = step.phase;
      const icon = document.createElement('span'),
        suffix = document.createElement('span');
      icon.className = 'step-icon';
      icon.setAttribute('aria-hidden', 'true');
      suffix.className = 'step-suffix';
      node.append(icon, step.label, suffix);
      list.append(node);
    }
    const summary = document.createElement('li');
    summary.className = 'step-summary';
    summary.append(document.createElement('strong'), document.createElement('span'));
    list.append(summary);
  }
  const nodes = list.querySelectorAll<HTMLElement>('.step-node');
  const summary = list.lastElementChild as HTMLElement;
  let summaryText = '等待对话开始',
    position = '0/5 步',
    summaryState = 'pending';
  steps.forEach(({ state, phase, label, link }, i) => {
    const node = nodes[i];
    if (link) (node.previousElementSibling as HTMLElement).dataset.link = link;
    const current = ['running', 'review', 'error'].includes(state);
    if (node.dataset.state !== state) {
      node.dataset.state = state;
      if (current) node.setAttribute('aria-current', 'step');
      else node.removeAttribute('aria-current');
      const icon = node.firstElementChild!;
      icon.textContent = '';
      if (iconPaths[state]) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg'),
          path = document.createElementNS(ns, 'path');
        svg.setAttribute('viewBox', '0 0 12 12');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.6');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        path.setAttribute('d', iconPaths[state]);
        svg.append(path);
        icon.append(svg);
      }
    }
    let suffix = '';
    if (phase === 'separate' && current && p?.batches.length) {
      const k = p.batches.filter((b) => b.result && view?.ready.has(b.result.path)).length;
      suffix = k + '/' + p.batches.length + ' 批';
    }
    node.classList.toggle('has-batch-count', Boolean(suffix));
    if (state === 'error') suffix += (suffix ? ' · ' : '') + labels.error;
    if (state === 'review' || (state === 'done' && i === 4)) suffix = labels[state];
    if (node.lastElementChild!.textContent !== suffix) node.lastElementChild!.textContent = suffix;
    if (current || (state === 'done' && i === 4)) {
      summaryState = state;
      summaryText = label + (current && suffix ? ' · ' + suffix : '');
      position = state === 'done' ? '已完成 · 5/5 步' : '第 ' + (i + 1) + '/5 步';
    }
  });
  summary.dataset.state = summaryState;
  if (['running', 'review', 'error'].includes(summaryState))
    summary.setAttribute('aria-current', 'step');
  else summary.removeAttribute('aria-current');
  if (summary.firstElementChild!.textContent !== summaryText)
    summary.firstElementChild!.textContent = summaryText;
  if (summary.lastElementChild!.textContent !== position)
    summary.lastElementChild!.textContent = position;
}

export function uiSplitRedoPrompt(batch: { index: number; inspection?: string }) {
  const baseText = `请重新生成第 ${batch.index} 批（--redo-batch ${batch.index}），已确认重新生成。`;
  const cleanInspection = batch.inspection?.trim();
  return cleanInspection ? `${baseText}\n反馈问题：${cleanInspection}` : baseText;
}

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
  // render() replaces the outer cards. Retain only the inner host for the
  // same node and owner, never handlers bound to a previous document.
  const cards = new WeakMap<
    object,
    {
      host: HTMLElement;
      owner: object;
      view?: CutView;
      key: string;
      media: Map<string, string>;
    }
  >();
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
      picked: false,
      texts: true,
      grid: false,
      listText: false,
      bg: 'checker',
      batch: -1,
      pressed: false,
      opacity: 0,
      lastOpacity: 0.45,
      bounds: false,
      cardScroll: 0,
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
  function backgroundControls(value: string, change: (bg: string) => void) {
    const swatches = el('div', 'swatches');
    for (const [bg, label] of [
      ['checker', '棋盘格'],
      ['light', '浅底'],
      ['dark', '深底'],
    ]) {
      const swatch = button('', () => change(bg), bg === value);
      swatch.classList.add('swatch', bg);
      swatch.title = label;
      swatch.setAttribute('aria-label', label);
      swatch.setAttribute('aria-pressed', String(value === bg));
      swatches.append(swatch);
    }
    return swatches;
  }
  interface GalleryImage {
    key: string;
    title: string;
    path: string;
    pressed?: string;
  }
  function showLightbox(key: string, parts: boolean) {
    const root = modal?.shadowRoot;
    const state = active && states.get(active);
    if (!root || !state || root.querySelector('.lightbox')) return;
    const gallery = (): GalleryImage[] => {
      if (!parts)
        return Array.from(root.querySelectorAll<HTMLButtonElement>('.pair-slot .zoom-target'))
          .filter((n) => n.querySelector('img')?.naturalWidth)
          .map((n) => ({ key: n.dataset.key!, title: n.dataset.label!, path: n.dataset.path! }));
      const view = o.view(active);
      const images: GalleryImage[] = [];
      for (const e of view?.progress.bbox?.elements || []) {
        const id = e.duplicateOf || e.id;
        const normal = view?.previews.get(id + '-normal');
        if (normal)
          images.push({
            key: e.id,
            title: e.name,
            path: normal.path,
            pressed: view?.previews.get(id + '-pressed')?.path,
          });
      }
      return images;
    };
    const fromBatch = parts && state.tab === 'logs';
    if (fromBatch) state.pressed = false;
    const first = gallery().find((n) => n.key === key);
    if (!first) return;
    let current: GalleryImage = first;
    const viewer = document.createElement('dialog');
    viewer.className = 'lightbox';
    viewer.setAttribute('aria-label', '高清图片预览');
    const stage = el('div', 'lightbox-stage'),
      photo = document.createElement('img');
    photo.className = 'lightbox-photo';
    photo.draggable = false;
    stage.append(photo);
    const closeButton = button('×', () => viewer.close());
    closeButton.className = 'lightbox-close';
    closeButton.setAttribute('aria-label', '关闭大图');
    const bar = el('div', 'lightbox-bar'),
      label = el('span', 'lightbox-label');
    function setBackground(bg: string) {
      state.bg = bg;
      stage.className = 'lightbox-stage ' + bg;
      for (const chip of Array.from(swatches.children)) {
        const selected = chip.classList.contains(bg);
        chip.classList.toggle('on', selected);
        chip.setAttribute('aria-pressed', String(selected));
      }
    }
    const swatches = backgroundControls(state.bg, setBackground);
    setBackground(state.bg);
    const zoom = button('1:1', toggleZoom);
    function toggleZoom() {
      const original = viewer.classList.toggle('original');
      zoom.textContent = original ? '适应' : '1:1';
      zoom.setAttribute('aria-pressed', String(original));
    }
    photo.ondblclick = toggleZoom;
    const variants = el('div', 'segmented');
    const variantButtons = [false, true].map((pressed) =>
      button(pressed ? '按下' : '常态', () => {
        state.pressed = pressed;
        display();
      })
    );
    variants.append(...variantButtons);
    function move(delta: number) {
      const items = gallery();
      if (!items.length) return;
      const index = items.findIndex((entry) => entry.key === current.key);
      current = items[(index + delta + items.length) % items.length];
      if (parts) {
        state.selected = current.key;
        state.pressed = false;
      }
      display();
    }
    const prev = button('‹', () => move(-1)),
      next = button('›', () => move(1));
    prev.setAttribute('aria-label', '上一张');
    next.setAttribute('aria-label', '下一张');
    function display() {
      variants.style.display = current.pressed ? '' : 'none';
      variantButtons.forEach((n, i) => {
        n.classList.toggle('on', state.pressed === Boolean(i));
        n.setAttribute('aria-pressed', String(state.pressed === Boolean(i)));
      });
      prev.disabled = next.disabled = gallery().length < 2;
      const path = (state.pressed && current.pressed) || current.path;
      photo.alt = current.title;
      label.textContent = current.title;
      photo.onload = () => {
        photo.style.width = (78 * photo.naturalWidth) / photo.naturalHeight + 'vh';
        label.textContent = current.title + ' · ' + photo.naturalWidth + '×' + photo.naturalHeight;
      };
      photo.onerror = () => {
        label.textContent = current.title + ' · 预览不可用';
      };
      photo.src = o.media(path);
      stage.scrollTop = stage.scrollLeft = 0;
    }
    viewer.onclick = (event) => {
      if (event.target === viewer) viewer.close();
    };
    viewer.onkeydown = (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        move(event.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    viewer.onclose = () => {
      viewer.remove();
      if (modal?.shadowRoot !== root) return;
      refresh();
      root
        .querySelector<HTMLButtonElement>('[data-key="' + CSS.escape(current.key) + '"]')
        ?.focus({ preventScroll: true });
      if (parts) root.querySelector('.middle .selected')?.scrollIntoView({ block: 'nearest' });
    };
    bar.append(label, swatches, zoom, variants, prev, next);
    if (fromBatch) {
      const inspect = button('在切片返修中查看 ↗', () => {
        state.selected = current.key;
        state.listText = false;
        state.tab = 'edit';
        viewer.close();
      });
      inspect.className = 'inspect-link';
      bar.append(inspect);
    }
    viewer.append(closeButton, stage, bar);
    root.append(viewer);
    display();
    viewer.showModal();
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
      const viewer = modal?.shadowRoot?.querySelector<HTMLDialogElement>('dialog.lightbox[open]');
      if (viewer) viewer.close();
      else close();
    }
  }
  function refresh() {
    if (world) decorate(world, true);
  }
  function paint(
    g: any,
    root: ShadowRoot,
    dialog: boolean,
    role = g.uiSplit.role,
    media?: Map<string, string>
  ) {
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
    const arrivals = uiSplitArrivals(reveals, g.uiSplit, dialog ? 'studio' : role, v);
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
      if (path) media?.set(path, url || '');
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
    function zoomTarget(key: string, label: string, path: string | undefined, parts = false) {
      const image = readableImage(path);
      if (!image || !path) return;
      const target = button('', () => showLightbox(key, parts));
      target.className = 'zoom-target';
      target.dataset.key = key;
      target.dataset.path = path;
      target.dataset.label = label;
      target.setAttribute('aria-label', '放大' + label);
      target.append(image);
      image.onerror = () => target.remove();
      return target;
    }
    function img(path?: string) {
      return (
        readableImage(path) ||
        el('span', 'notice', path && v?.ready.has(path) ? '正在读取' : '等待素材')
      );
    }
    if (!state.selected && elems.length) state.selected = elems[0].id;
    function pick(id: string) {
      state.picked = true;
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
    function deliveryButton(kind: 'editor' | 'zip') {
      const editor = kind === 'editor';
      const label = editor ? '打开 UI 编辑器' : '下载 ZIP';
      const supported = editor ? o.host.openUiSplitEditor : o.host.downloadUiSplit;
      const control = button(
        label,
        editor ? () => o.openEditor(g.id) : download,
        editor && done && Boolean(supported)
      );
      control.dataset.action = kind;
      if (editor && dialog) control.className = 'primary';
      control.disabled = !done || !supported;
      if (!done)
        control.title = editor && !dialog ? '对话确认后可打开 UI 编辑器' : '对话确认后可用';
      else control.title = supported ? label : '宿主未提供 UI 编辑器';
      return control;
    }
    function act(label: string, fn: () => void, on = false, action?: string) {
      const control = button(
        label,
        () => {
          fn();
          refresh();
        },
        on
      );
      if (action) control.dataset.action = action;
      return control;
    }
    function previewChip(label: string, key: 'texts' | 'bounds') {
      const chip = act(
        label,
        () => {
          state[key] = !state[key];
        },
        state[key]
      );
      chip.classList.add('chip');
      chip.setAttribute('aria-pressed', String(state[key]));
      return chip;
    }
    function textSwitch() {
      return previewChip('文字', 'texts');
    }
    function boundsSwitch() {
      return previewChip('边界', 'bounds');
    }
    function assemble(stage: HTMLElement, interactive = false) {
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
      const surface = el('div', 'imagebox' + (state.bounds ? ' bounds' : ''));
      stage.append(surface);
      const running = p?.phase !== 'review' && p?.phase !== 'done';
      const readyCount = elems.filter((e) => bound(e)).length;
      if (running && readyCount < elems.length) {
        const blueprint = readableImage(cutPath) || readableImage(g.uiSplit.sourcePath);
        if (blueprint) {
          blueprint.className = 'blueprint';
          blueprint.alt = '';
          blueprint.onerror = () => {
            const original = readableImage(g.uiSplit.sourcePath);
            if (original && blueprint.src !== original.src) {
              original.className = 'blueprint';
              original.alt = '';
              original.onerror = () => original.remove();
              blueprint.replaceWith(original);
            } else blueprint.remove();
          };
          surface.append(blueprint);
        }
      }
      const showSelection = dialog && (!running || readyCount > 0 || state.picked);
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
        const b = bound(
          e,
          state.selected === e.id && state.pressed && dialog ? 'pressed' : 'normal'
        );
        const n = interactive ? button('', () => pick(e.id)) : el('div');
        n.className =
          'layer' +
          fresh(b?.path) +
          (!b ? (generating(e) ? ' in-progress' : ' missing') : '') +
          (showSelection && state.selected === e.id ? ' selected' : '');
        n.dataset.element = e.id;
        n.title = e.name + (b ? ' · ' + b.width + '×' + b.height : ' · 待拼合');
        if (b) n.append(img(b.path));
        place(n, e.bbox);
        if (
          showSelection &&
          !txt &&
          item &&
          (e.duplicateOf || e.id) === (item.duplicateOf || item.id)
        )
          marks.push({ bbox: e.bbox, label: e.name });
      }
      if (state.texts)
        for (const t of texts) {
          const parent = t.parentId && component(t.parentId);
          if (running && (!readyCount || (parent && !bound(parent)))) continue;
          const n = el(
            'span',
            'textlayer' + (dialog && state.selected === t.id ? ' selected' : ''),
            t.text
          );
          n.dataset.textId = t.id;
          if (dialog && interactive) {
            n.classList.add('hit');
            n.onclick = () => pick(t.id);
            n.title = t.text;
            if (state.selected === t.id) marks.push({ bbox: t.bbox, label: t.text });
          }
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
        ghost.style.opacity = String(state.opacity);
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

    function generating(e: UiBboxElement) {
      return (
        !p?.error &&
        p?.phase === 'separate' &&
        pendingBatch !== undefined &&
        batchFor.get(e.duplicateOf || e.id) === pendingBatch
      );
    }
    function thumb(e: UiBboxElement) {
      const b = bound(e);
      const n = button('', () => pick(e.id));
      const current = generating(e);
      n.className =
        'tile' +
        (dialog && state.selected === e.id ? ' selected' : '') +
        (!b ? (current ? ' in-progress' : ' pending-queue') : '');
      const pic = el('span', 'thumb ' + (b ? state.bg + fresh(b.path) : 'placeholder'));
      if (b) pic.append(img(b.path));
      else if (current) pic.append(el('span', 'spinner-ring'));
      const dimText = b ? b.width + '×' + b.height : current ? '生成中…' : '';
      const caption = el('span', 'caption', e.name);
      caption.append(el('small', 'dimensions', dimText + (bound(e, 'pressed') ? ' · 双态' : '')));
      n.dataset.item = e.id;
      n.append(pic, caption);
      n.title = e.name;
      return n;
    }
    function ghostControls(row: HTMLElement) {
      const range = document.createElement('input');
      range.type = 'range';
      range.min = '0';
      range.max = '100';
      range.value = String(Math.round(state.opacity * 100));
      range.setAttribute('aria-label', '原稿叠影透明度');
      const value = el('span', 'opacity-value', range.value + '%');
      const toggle = button('原稿叠影', () => setOpacity(state.opacity ? 0 : state.lastOpacity));
      function setOpacity(opacity: number) {
        state.opacity = opacity;
        if (opacity) state.lastOpacity = opacity;
        range.value = String(Math.round(opacity * 100));
        value.textContent = range.value + '%';
        toggle.setAttribute('aria-pressed', String(opacity > 0));
        const ghost = root.querySelector<HTMLElement>('.ghost');
        if (ghost) ghost.style.opacity = String(opacity);
      }
      toggle.setAttribute('aria-pressed', String(state.opacity > 0));
      range.oninput = () => setOpacity(Number(range.value) / 100);
      const finishDrag = () => {
        if (!range.dataset.dragging) return;
        delete range.dataset.dragging;
        if (world && range.isConnected) decorate(world);
      };
      range.onpointerdown = () => {
        range.dataset.dragging = 'true';
      };
      range.onpointerup =
        range.onpointercancel =
        range.onlostpointercapture =
        range.onchange =
          finishDrag;
      row.append(toggle, range, value);
    }
    const prior = root.querySelector('.scroll')?.scrollTop || 0;
    const focusBatch = !root.querySelector('.batch-grid');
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
      if (split && texts.length) top.append(el('small', 'muted', texts.length + ' 文字'));
      if (!split && !(legacy && state.grid)) {
        if (texts.length) top.append(textSwitch());
        if (elems.length) top.append(boundsSwitch());
      }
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
        const cards = elems.slice();
        if (elems.length > 16 && p?.phase === 'separate') {
          const priority = (e: UiBboxElement) => {
            const batch = batchFor.get(e.duplicateOf || e.id) ?? -1;
            return uiSplitGridRank(Boolean(bound(e)), batch, pendingBatch, p.batches.length);
          };
          cards.sort((a, b) => priority(a) - priority(b));
        }
        cards.forEach((e) => grid.append(thumb(e)));
        grid.addEventListener(
          'wheel',
          (event) => {
            if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
          },
          { passive: true }
        );
        grid.onscroll = () => {
          state.cardScroll = grid.scrollTop;
        };
        stage.append(grid);
      } else assemble(stage, true);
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
        footer.prepend(deliveryButton('editor'));
        if (o.host.downloadUiSplit) footer.append(deliveryButton('zip'));
      } else {
        if (!split && o.host.openUiSplitEditor) footer.append(deliveryButton('editor'));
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
        if (!split && o.host.downloadUiSplit) footer.append(deliveryButton('zip'));
      }
      frame.append(top, stage, footer);
      root.append(frame);
      const scrollGrid = frame.querySelector<HTMLElement>('.grid.compact');
      if (scrollGrid) scrollGrid.scrollTop = state.cardScroll;
      return;
    }
    paintedView = v;
    paintedStatus = statusKey(g);
    const shade = root.querySelector<HTMLElement>('.sheet') || el('div', 'sheet'),
      panel = shade.querySelector<HTMLElement>('.panel') || el('section', 'panel'),
      head = el('header', 'head'),
      tabs = panel.querySelector<HTMLElement>('.head .tabs') || el('div', 'tabs segmented'),
      steps = panel.querySelector<HTMLOListElement>('.stepper') || document.createElement('ol'),
      body = el('div', 'body');
    updateUiSplitStepper(steps, v);
    const source =
      !box &&
      o
        .current()
        ?.nodes.find(
          (n: any) =>
            n.type === 'image' &&
            (g.uiSplit.sourceId
              ? n.id === g.uiSplit.sourceId
              : n.assetPath === g.uiSplit.sourcePath)
        );
    const size =
      box?.design ||
      (source?.imageInfo?.width && source.imageInfo.height ? source.imageInfo : source);
    const aspect = size?.height ? size.width / size.height : 0;
    panel.dataset.aspect = String(aspect);
    const resize = () => {
      const w = panel.clientWidth;
      panel.classList.toggle('compact-head', w < 480);
      panel.classList.toggle('wide', w >= 1040);
      panel.classList.toggle('one-batch', w < 780);
      panel.classList.toggle('narrow', w < 860);
      const composite = panel.querySelector<HTMLElement>('.landscape .composite');
      // Fit the dialog to the design when width limits the horizontal preview.
      // Read the live layout so the same observer handles tab and phase changes.
      const ratio = Number(panel.dataset.aspect);
      panel.style.maxHeight =
        composite && w >= 860 && ratio > 0
          ? Math.ceil(
              Math.min(
                820,
                panel.offsetHeight - composite.clientHeight + composite.clientWidth / ratio
              )
            ) + 'px'
          : '';

      panel
        .querySelectorAll('.stage')
        .forEach((n) => n.dispatchEvent(new Event('ui-split-resize')));
    };
    if (!panel.isConnected) {
      const observer = new ResizeObserver(resize);
      observer.observe(panel);
      modalObserver = observer;
    }
    panel.setAttribute('aria-label', 'UI 切片返修');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    shade.onclick = (e) => {
      if (e.target === shade) close();
    };
    const x = button('×', close);
    x.className = 'close';
    x.setAttribute('aria-label', '关闭返修页');
    const file = el('strong', 'filename', g.uiSplit.sourcePath.split('/').pop() || g.uiSplit.name);
    file.title = g.uiSplit.sourcePath;
    const identity = el('div', 'identity');
    identity.append(file);
    if (box) identity.append(el('small', 'muted', box.design.width + '×' + box.design.height));
    const existingHead = panel.querySelector<HTMLElement>('.head');
    if (existingHead) existingHead.querySelector('.identity')?.replaceWith(identity);
    else head.append(identity, tabs, x);
    tabs.dataset.tab = state.tab;
    while (tabs.firstChild) tabs.firstChild.remove();
    [
      ['edit', '切片返修'],
      ['logs', '过程批次 (' + (p?.batches.length || 0) + ')'],
    ].forEach(([id, label]) =>
      tabs.append(
        act(
          label,
          () => {
            state.tab = id;
          },
          state.tab === id,
          'tab-' + id
        )
      )
    );
    shade.onkeydown = null;
    if (state.tab === 'edit') {
      const isLandscape = aspect > 1.15;
      body.className = 'body edit' + (isLandscape ? ' landscape' : '');
      const left = el('div', 'preview-column'),
        middle = el('div', 'middle'),
        right = el('div', 'detail');
      const tools = el('div', 'strip'),
        grid = el('div', 'grid scroll'),
        modes = el('div', 'segmented');
      const selectList = (text: boolean) => {
        state.listText = text;
        state.selected = (text ? texts : elems)[0]?.id || '';
        state.pressed = false;
        if (text) state.texts = true;
      };
      modes.append(
        act('组件 ' + elems.length, () => selectList(false), !state.listText, 'components'),
        act('文字 ' + texts.length, () => selectList(true), state.listText, 'texts')
      );
      const swatches = backgroundControls(state.bg, (bg) => {
        state.bg = bg;
        refresh();
      });
      tools.append(modes, swatches);
      if (state.listText)
        for (const t of texts) {
          const n = button(t.text, () => pick(t.id));
          n.className = 'texttile' + (t.id === state.selected ? ' selected' : '');
          n.dataset.item = t.id;
          grid.append(n);
        }
      else elems.forEach((e) => grid.append(thumb(e)));
      middle.append(tools, grid);
      const composite = el('div', 'stage checker composite'),
        bar = el('div', 'strip preview-strip');
      const chips = el('div', 'chips'),
        ghostBar = el('div', 'ghost-tools');
      chips.append(textSwitch(), boundsSwitch());
      ghostControls(ghostBar);
      bar.append(chips, ghostBar);
      assemble(composite, true);
      left.append(bar, composite);
      const stage = el('div', 'stage single-stage ' + state.bg);
      const preview = el('div', 'inspector-info'),
        title = el('strong', 'detail-title', txt ? txt.text : item?.name || '等待识别');
      title.title = title.textContent || '';
      const heading = el('div', 'inspector-heading'),
        meta = el('div', 'preview-meta');
      const list = state.listText ? texts : elems;
      const idx = Math.max(
        0,
        list.findIndex((e) => e.id === state.selected)
      );
      const navigate = (delta: number) => {
        if (list.length) pick(list[(idx + delta + list.length) % list.length].id);
      };
      const nav = el('div', 'item-nav');
      const arrow = (label: string, delta: number) => {
        const n = button(delta < 0 ? '‹' : '›', () => navigate(delta));
        n.title = label;
        n.setAttribute('aria-label', label);
        n.disabled = list.length < 2;
        return n;
      };
      nav.append(
        arrow('上一个', -1),
        el('small', '', (list.length ? idx + 1 : 0) + '/' + list.length),
        arrow('下一个', 1)
      );
      heading.append(title, nav);
      preview.append(heading, meta);
      shade.onkeydown = (e) => {
        const target = e.target as HTMLElement;
        if (
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          target.closest('input,textarea,select,[contenteditable=true]')
        )
          return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          navigate(e.key === 'ArrowLeft' ? -1 : 1);
        }
      };
      if (txt && box) {
        const [x, y, w, h] = txt.bbox;
        meta.textContent =
          x + ', ' + y + ' · ' + w + '×' + h + ' · ' + Math.round(h * 0.88) + ' px · ' + txt.color;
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
        const target = zoomTarget(item!.id, item!.name, binding.path, true);
        if (target) stage.append(target);
        meta.textContent = binding.width + '×' + binding.height + ' · PNG';
      } else if (item && generating(item)) {
        const hint = el('div', 'generating-preview');
        hint.append(el('span', 'spinner-ring'), el('span', '', '正在分离生成…'));
        stage.append(hint);
      } else stage.append(el('span', 'notice', '等待组件'));
      if (!txt && item && bound(item, 'pressed')) {
        const variants = el('div', 'segmented variants');
        variants.append(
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
        stage.append(variants);
      }
      const batch =
        p?.batches.findIndex((b) =>
          b.slots.some(
            (slot) => slot.elementId === (txt ? txt.parentId : item?.duplicateOf || item?.id)
          )
        ) ?? -1;
      if (p && batch >= 0) {
        const origin = act('批次 #' + p.batches[batch].index + ' ↗', () => {
          state.batch = batch;
          state.tab = 'logs';
        });
        origin.className = 'origin';
        meta.append(origin);
      }
      const controls = el('div', 'item-actions');
      if (binding && !txt) {
        if (o.host.addToChat)
          controls.append(
            button('发到对话', () => o.host.addToChat([{ nodeId: g.id, assetPath: binding.path }]))
          );
        controls.append(button('复制到画布', () => o.copy(active, binding)));
      }
      right.append(stage, preview, controls);
      if (isLandscape) left.append(right);
      body.append(left, middle);
      if (!isLandscape) body.append(right);
    } else {
      const logs = el('div', 'logs scroll'),
        pair = el('div', 'pair');
      const slot = (key: string, label: string, path?: string) => {
        const cell = el('span', 'pair-slot');
        const target = zoomTarget(key, label, path);
        if (target) cell.append(target);
        return cell;
      };
      const indexes = p?.batches.map((batch) => batch.index) || [];
      pair.append(
        el('b', '', '底图预处理'),
        slot('source', '原稿', g.uiSplit.sourcePath),
        el('span', '', '原稿'),
        el('span', 'muted', '→'),
        slot('cut', '去文字底图', cutPath),
        el('span', '', '去文字底图'),
        el(
          'small',
          'batch-count',
          indexes.length
            ? `共 ${indexes.length} 批（#${Math.min(...indexes)}–#${Math.max(...indexes)}）· 已分离 ${finishedBatches} 批`
            : '共 0 批'
        )
      );
      const cards = el('div', 'batch-grid');
      p?.batches.forEach((b, i) => {
        const ready = Boolean(b.result && v?.ready.has(b.result.path));
        const current = !p.error && p.phase === 'separate' && i === pendingBatch;
        const ids = Array.from(new Set(b.slots.map((slot) => slot.elementId)));
        const row = el(
          'section',
          'batch' +
            (state.batch === i ? ' highlight' : '') +
            (current ? ' current' : ready ? '' : ' queued')
        );
        row.dataset.batch = String(b.index);
        row.classList.toggle('flagged', Boolean(b.inspection));
        const header = el('div', 'batch-head');
        header.append(
          el('strong', '', '批次 #' + b.index),
          el(
            'span',
            'batch-state ' +
              (b.inspection ? 'issue' : ready ? 'ready' : current ? 'working' : 'queued'),
            b.inspection ? '⚠ 建议重做' : ready ? '已分离' : current ? '正在分离切图…' : '待分离'
          ),
          el(
            'small',
            'batch-count',
            ids.length +
              ' 组件' +
              (b.slots.length > ids.length ? ' · ' + b.slots.length + ' 图' : '')
          )
        );
        if (
          (ready || b.inspection) &&
          g.uiSplit.chatId &&
          o.host.canPrefillSpriteChat &&
          o.host.openSpriteChat
        ) {
          const label = b.inspection ? '立即重做第 ' + b.index + ' 批' : '重做此批';
          const redo = button(label, async () => {
            await o.host.openSpriteChat(g.uiSplit.chatId, uiSplitRedoPrompt(b));
            if (!root.host.isConnected) return;
            root.querySelector('.studio-toast')?.remove();
            const toast = el('div', 'studio-toast', '已带入指令到切分对话，请在会话中发送');
            toast.setAttribute('role', 'status');
            root.append(toast);
            window.setTimeout(() => toast.remove(), 3200);
          });
          redo.className = 'redo';
          redo.dataset.action = 'redo';
          header.append(redo);
        }
        const content = el('div', 'batch-content'),
          items = el('div', 'batch-items');
        if (ready || current) {
          const sheets = el('div', 'sheets');
          sheets.append(
            slot(
              'layout-' + i,
              '批次 #' + b.index + ' · 预排图',
              p.artifacts.find((a) => a.key === 'prelayout-' + b.index)?.path
            ),
            el('span', 'muted', '→'),
            slot('result-' + i, '批次 #' + b.index + ' · 分离图', b.result?.path)
          );
          content.append(sheets);
        }
        for (const id of ready ? ids : ids.slice(0, 3)) {
          const e = component(id);
          const binding = e && bound(e);
          if (ready && binding) {
            const n = button('', () => showLightbox(id, true));
            n.className = 'batch-thumb checker';
            n.dataset.key = id;
            n.title = e!.name;
            n.setAttribute('aria-label', e!.name);
            n.append(img(binding.path));
            items.append(n);
          } else items.append(el('span', 'pill', e?.name || id));
        }
        if (!ready && ids.length > 3)
          items.append(el('span', 'pill more-count', '+' + (ids.length - 3) + ' 个组件'));
        items.classList.add(ready ? 'batch-slices' : 'batch-tags');
        content.append(items);
        row.append(header, content);
        if (b.inspection) {
          const note = el('p', 'inspection', 'AI 质检：' + b.inspection);
          note.title = b.inspection;
          row.append(note);
        }
        cards.append(row);
      });
      logs.append(pair, cards);
      if (
        !p?.batches.length &&
        p &&
        !p.error &&
        ['remove_text', 'recognize_elements', 'recognize_text', 'separate'].includes(p.phase)
      ) {
        const island = el('div', 'planning');
        island.setAttribute('role', 'status');
        const text = el('div');
        text.append(
          el('strong', '', 'AI 正在进行结构识图与批次规划…'),
          el('small', '', cutPath ? '已完成去文字底图 · 即将生成切分流水线' : '正在准备去文字底图')
        );
        island.append(el('span', 'spinner-ring'), text);
        logs.append(island);
      }
      body.append(logs);
    }
    footer.className = 'studio-footer';
    const summary = el('div', 'footer-status');
    summary.append(
      el(
        'span',
        '',
        elems.length +
          ' 组件 · ' +
          texts.length +
          ' 文字' +
          (p?.phase === 'review' && !p.error ? ' · 待对话确认' : '')
      )
    );
    if (g.uiSplit.chatId && o.host.openSpriteChat) {
      const link = button('回到原对话 ↗', chat);
      link.className = 'chat-link';
      summary.append(link);
    }
    const delivery = el('div', 'delivery');
    if (o.host.downloadUiSplit) delivery.append(deliveryButton('zip'));
    if (o.host.openUiSplitEditor) delivery.append(deliveryButton('editor'));
    footer.append(summary, delivery);
    if (existingHead) {
      Array.from(panel.children).forEach((child) => {
        if (child !== existingHead && child !== steps) child.remove();
      });
      panel.append(body, footer);
    } else {
      panel.append(head, steps, body, footer);
      shade.append(panel);
      root.append(shade);
    }
    requestAnimationFrame(resize);
    const sc = root.querySelector('.scroll');
    if (sc) sc.scrollTop = prior;
    if (state.tab === 'logs' && state.batch >= 0 && focusBatch)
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
  // Match semantic controls, not their position or a label containing a changing count.
  function focusKey(control: HTMLElement) {
    const { action, item, element, key } = control.dataset;
    return JSON.stringify([
      control.closest<HTMLElement>('.batch')?.dataset.batch,
      control.tagName,
      action,
      item,
      element,
      key,
      action || item || element || key
        ? undefined
        : control.getAttribute('aria-label') || control.textContent,
    ]);
  }
  function decorate(w: HTMLElement, userChange = false) {
    world = w;
    const doc = o.current();
    if (modal && canvasId !== doc?.id) close();
    if (canvasId !== doc?.id) reveals.clear();
    canvasId = doc?.id;
    const replaced = active && !doc?.nodes.includes(active);
    if (replaced) {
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
      const role = node.uiSplitRole || g.uiSplit.role;
      const view = o.view(g);
      const prior = cards.get(node);
      const key = JSON.stringify([
        canvasId,
        g.id,
        g.uiSplit.name,
        g.uiSplit.sourcePath,
        g.uiSplit.layout,
        role,
        statusKey(g),
        document.documentElement.dataset.theme,
        document.body.dataset.theme,
      ]);
      const reuse =
        prior &&
        prior.owner === g &&
        prior.view === view &&
        prior.key === key &&
        !userChange &&
        [...prior.media].every(([path, url]) => (o.media(path) || '') === url);
      const host = prior?.host || el('div', 'ui-split-result');
      if (!host.shadowRoot) {
        host.style.cssText =
          'position:absolute;top:0;right:0;bottom:0;left:0;z-index:2;pointer-events:auto';
        host.attachShadow({ mode: 'open' });
      }
      if (host.parentElement !== card) {
        card.querySelector('.ui-split-result')?.remove();
        card.append(host);
      }
      if (reuse) continue;
      host.dataset.role = role || 'legacy';
      const openCurrent = (event: Event) => {
        event.stopPropagation();
        const current = o.current();
        const member = current?.nodes.find((n: any) => n.id === node.id);
        const owner = member?.uiSplitRole
          ? current.nodes.find(
              (n: any) => n.id === member.sectionId && n.uiSplit?.layout === 'group'
            )
          : member;
        if (!owner?.uiSplit || current.id !== canvasId) return;
        const state = states.get(owner);
        if (state) state.tab = 'edit';
        open(owner);
      };
      host.ondblclick = openCurrent;
      // The board captures the pointer and replaces the outer article on selection.
      // Recognize the second press here when Chrome cannot dispatch dblclick.
      let press: PointerEvent | undefined;
      host.onpointerdown = (event) => {
        if (event.button !== 0 || event.pointerType !== 'mouse') return;
        if (
          press &&
          event.timeStamp - press.timeStamp < 450 &&
          Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) <= 4
        ) {
          press = undefined;
          event.preventDefault();
          openCurrent(event);
        } else press = event;
      };
      const media = new Map<string, string>();
      paint(g, host.shadowRoot!, false, role, media);
      cards.set(node, { host, owner: g, key, view, media });
    }
    if (modal && active) {
      const root = modal.shadowRoot!;
      const changed =
        replaced || paintedView !== o.view(active) || paintedStatus !== statusKey(active);
      // Preserve the native thumb during a drag, then restore keyboard focus on repaint.
      const slider = root.querySelector<HTMLInputElement>('input[type=range]');
      if (userChange || (changed && !slider?.dataset.dragging)) {
        const focused = root.activeElement;
        const controls = '.panel button, .panel input';
        const key =
          focused instanceof HTMLElement && focused.matches(controls) && focusKey(focused);
        paint(active, root, true);
        if (key && !root.activeElement) {
          const replacement = Array.from(root.querySelectorAll<HTMLElement>(controls)).find(
            (control) => focusKey(control) === key && !control.matches(':disabled')
          );
          (replacement || root.querySelector<HTMLElement>('.close'))?.focus({
            preventScroll: true,
          });
        }
      } else if (changed) {
        const steps = root.querySelector<HTMLOListElement>('.stepper');
        if (steps) updateUiSplitStepper(steps, o.view(active));
      }
    }
  }
  return { decorate, open };
}
