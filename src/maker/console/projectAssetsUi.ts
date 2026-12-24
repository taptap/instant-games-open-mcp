export const projectAssetsStyles = String.raw`
main[data-view="project-assets"]{max-width:none;padding:0;height:100%;min-height:0;overflow:hidden;display:flex;flex-direction:column}
.pa-shell{flex:1;min-height:0;display:flex;background:var(--surface);backdrop-filter:blur(8px);overflow:hidden;position:relative;--pa-folder:#edb359;--pa-image:#45c9a8;--pa-audio:#ef82b1;--pa-model:#a98ef8;--pa-video:#f09c64;--pa-code:#6bb0fc;--pa-config:#e0c064;--pa-other:var(--muted)}
:root[data-theme="light"] .pa-shell{--pa-folder:#c4841d;--pa-image:#0f8d6f;--pa-audio:#c4457b;--pa-model:#7b4ad4;--pa-video:#cf6918;--pa-code:#286ec2;--pa-config:#9f7814}
.pa-tree-pane{width:252px;min-width:184px;max-width:420px;flex:none;display:flex;flex-direction:column;min-height:0;border-right:1px solid var(--border);background:color-mix(in srgb,var(--bg) 52%,var(--surface))}
.pa-shell.is-tree-hidden .pa-tree-pane,.pa-shell.is-tree-hidden .pa-resizer{display:none}
.pa-tree-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:10px 10px 10px 14px;border-bottom:1px solid var(--border);flex:none}
.pa-tree-title{font-size:12px;font-weight:600;color:var(--muted);letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pa-tree-tools{display:flex;align-items:center;gap:2px}
.pa-icon-btn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;min-height:28px;padding:0;border:1px solid transparent;border-radius:var(--radius-xs);background:transparent;color:var(--muted);cursor:pointer;flex:none}
.pa-icon-btn:hover:not(:disabled){background:var(--soft);color:var(--text);border-color:var(--border)}
.pa-icon-btn.is-active{background:color-mix(in srgb,var(--primary) 16%,var(--soft));color:var(--primary);border-color:color-mix(in srgb,var(--primary) 42%,transparent)}
.pa-tree-scroll{flex:1;min-height:0;overflow:auto;padding:6px 6px 14px}
.pa-tree-row{display:flex;align-items:center;gap:4px;min-height:28px;padding:3px 8px 3px 4px;border-radius:6px;cursor:pointer;user-select:none;color:var(--text);font-size:13px;line-height:1.35;white-space:nowrap}
.pa-tree-row:hover{background:var(--soft)}
.pa-tree-row.is-active{background:color-mix(in srgb,var(--primary) 16%,var(--soft));color:var(--text);font-weight:600}
.pa-tree-row.is-readonly{color:var(--muted)}
.pa-tree-row.is-readonly .pa-tree-label{color:var(--muted);opacity:.62}
.pa-tree-row.is-readonly .pa-icon{color:var(--muted)!important;opacity:.5;filter:grayscale(1)}
.pa-tree-row.is-readonly .pa-tree-chevron{opacity:.5}
.pa-tree-row.is-readonly:hover .pa-tree-label,.pa-tree-row.is-readonly.is-active .pa-tree-label{opacity:.85}
.pa-tree-row.is-readonly:hover .pa-icon,.pa-tree-row.is-readonly.is-active .pa-icon{opacity:.72}
.pa-tree-chevron{width:18px;height:18px;min-height:18px;padding:0;border:0;background:transparent;color:var(--muted);display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:4px}
.pa-tree-chevron:hover:not(:disabled){background:var(--soft-hover);color:var(--text)}
.pa-tree-chevron.is-empty{visibility:hidden;pointer-events:none}
.pa-tree-chevron svg{width:12px;height:12px;transition:transform .14s ease}
.pa-tree-chevron.is-open svg{transform:rotate(90deg)}
.pa-tree-label{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis}
.pa-tree-more{margin:2px 0 4px;padding:3px 8px;min-height:24px;font-size:11px;color:var(--muted);border:0;background:transparent;justify-content:flex-start}
.pa-tree-more:hover{background:var(--soft);color:var(--text)}
.pa-resizer{width:5px;flex:none;cursor:col-resize;background:transparent;position:relative;z-index:2;margin-left:-2px;margin-right:-3px}
.pa-resizer:hover,.pa-resizer.is-dragging{background:color-mix(in srgb,var(--primary) 45%,transparent)}
.pa-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;position:relative;overflow:hidden}
.pa-topbar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;border-bottom:1px solid var(--border);flex:none;flex-wrap:wrap;background:color-mix(in srgb,var(--surface) 88%,var(--bg))}
.pa-crumb-wrap{display:flex;align-items:center;gap:4px;min-width:0;flex:1;overflow-x:auto;scrollbar-width:none}
.pa-crumb-wrap::-webkit-scrollbar{display:none}
.pa-crumb-btn{min-height:26px;padding:2px 7px;border:0;background:transparent;color:var(--muted);font-size:13px;border-radius:6px;white-space:nowrap}
.pa-crumb-btn:hover{background:var(--soft);color:var(--text)}
.pa-crumb-btn.is-current{color:var(--text);font-weight:600}
.pa-crumb-sep{color:var(--muted);opacity:.55;font-size:12px;flex:none}
.pa-top-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.pa-top-actions button{min-height:28px;padding:4px 10px;font-size:12px}
.pa-top-actions button.is-active{background:color-mix(in srgb,var(--primary) 16%,var(--soft));border-color:color-mix(in srgb,var(--primary) 48%,transparent);color:var(--primary)}
.pa-top-check{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 10px;border:1px solid var(--border);border-radius:var(--radius-xs);background:var(--bg);color:var(--muted);font-size:12px;cursor:pointer;user-select:none;transition:border-color .12s ease,background .12s ease,color .12s ease}
.pa-top-check:hover{border-color:var(--border-strong);color:var(--text)}
.pa-top-check.is-active{background:color-mix(in srgb,var(--primary) 12%,var(--soft));border-color:color-mix(in srgb,var(--primary) 42%,transparent);color:var(--text)}
.pa-top-check input{width:14px;height:14px;margin:0;accent-color:var(--primary);cursor:pointer}
.pa-filterbar{display:flex;align-items:center;gap:8px;padding:8px 14px;border-bottom:1px solid var(--border);flex:none;flex-wrap:wrap}
.pa-search{flex:1;min-width:160px;max-width:300px;height:30px;padding:0 10px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);font-size:12px}
.pa-select{height:30px;padding:0 8px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);font-size:12px}
.pa-segment{display:inline-flex;align-items:center;padding:2px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);gap:2px}
.pa-segment button{min-height:24px;padding:2px 8px;border:0;background:transparent;font-size:12px;color:var(--muted);border-radius:5px}
.pa-segment button.is-active{background:var(--soft-hover);color:var(--text);font-weight:600}
.pa-scale{width:76px;accent-color:var(--primary)}
.pa-count-meta{font-size:12px;color:var(--muted);margin-left:auto;white-space:nowrap}
.pa-content{flex:1;min-height:0;overflow:auto;padding:14px;--pa-card-min:176px}
.pa-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--pa-card-min),1fr));gap:12px}
.pa-card{position:relative;display:flex;flex-direction:column;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg);overflow:hidden;cursor:pointer;user-select:none;transition:border-color .12s ease,background .12s ease,box-shadow .12s ease;text-align:left}
.pa-card:hover{border-color:color-mix(in srgb,var(--text) 24%,transparent);background:color-mix(in srgb,var(--soft) 50%,var(--bg))}
.pa-card.is-selected{border-color:var(--primary);box-shadow:0 0 0 1px color-mix(in srgb,var(--primary) 50%,transparent);background:color-mix(in srgb,var(--primary) 8%,var(--bg))}
.pa-card-check{position:absolute;top:8px;left:8px;z-index:2;width:18px;height:18px;margin:0;accent-color:var(--primary);cursor:pointer;opacity:0;transition:opacity .12s ease}
.pa-shell.is-selecting .pa-card-check,.pa-card.is-selected .pa-card-check,.pa-card:hover .pa-card-check{opacity:1}
.pa-card-thumb{height:126px;display:flex;align-items:center;justify-content:center;position:relative;overflow:hidden;background:color-mix(in srgb,var(--soft) 70%,var(--bg))}
.pa-card-thumb.is-checker{background:repeating-conic-gradient(color-mix(in srgb,var(--text) 6%,transparent) 0% 25%,transparent 0% 50%) 50%/14px 14px}
.pa-card-thumb img{max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;display:block}
.pa-card-thumb .pa-thumb-loading{font-size:11px;color:var(--muted)}
.pa-card-thumb .pa-big-icon{width:40px;height:40px;opacity:.92}
.pa-card-badge{position:absolute;right:7px;bottom:7px;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:600;background:rgba(0,0,0,.62);color:#eef2f5;letter-spacing:.02em}
.pa-card-body{padding:9px 10px;display:flex;flex-direction:column;gap:3px;min-width:0}
.pa-card-name{font-size:12.5px;font-weight:500;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pa-card-meta{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pa-list{display:flex;flex-direction:column;border:1px solid var(--border);border-radius:var(--radius-md);overflow:hidden;background:var(--bg)}
.pa-list-head,.pa-list-row{display:grid;grid-template-columns:28px 34px minmax(0,1fr) 84px 96px 136px;align-items:center;gap:8px;padding:7px 12px}
.pa-list-head{font-size:11px;font-weight:600;color:var(--muted);border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--soft) 65%,var(--bg))}
.pa-list-row{font-size:13px;border-bottom:1px solid var(--border);cursor:pointer;user-select:none}
.pa-list-row:last-child{border-bottom:0}
.pa-list-row:hover{background:var(--soft)}
.pa-list-row.is-selected{background:color-mix(in srgb,var(--primary) 12%,var(--bg))}
.pa-list-check{width:15px;height:15px;margin:0;accent-color:var(--primary);cursor:pointer}
.pa-list-thumb{width:28px;height:28px;border-radius:5px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:var(--soft)}
.pa-list-thumb img{width:100%;height:100%;object-fit:contain}
.pa-list-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:flex;align-items:center;gap:6px}
.pa-meta-pill{display:inline-flex;align-items:center;padding:1px 5px;border-radius:4px;font-size:10px;background:var(--soft);color:var(--muted);flex:none}
.pa-card.is-readonly{background:color-mix(in srgb,var(--bg) 72%,var(--surface));border-color:color-mix(in srgb,var(--border) 82%,transparent)}
.pa-card.is-readonly .pa-card-thumb .pa-big-icon,.pa-card.is-readonly .pa-card-thumb img{color:var(--muted)!important;opacity:.46;filter:grayscale(1)}
.pa-card.is-readonly .pa-card-name{color:var(--muted);opacity:.68}
.pa-card.is-readonly .pa-card-meta{opacity:.58}
.pa-card.is-readonly:hover .pa-card-thumb .pa-big-icon,.pa-card.is-readonly:hover .pa-card-thumb img{opacity:.68}
.pa-card.is-readonly:hover .pa-card-name{opacity:.86}
.pa-list-row.is-readonly .pa-list-thumb .pa-icon,.pa-list-row.is-readonly .pa-list-thumb img{color:var(--muted)!important;opacity:.46;filter:grayscale(1)}
.pa-list-row.is-readonly .pa-list-name,.pa-list-row.is-readonly .pa-list-cell{color:var(--muted);opacity:.66}
.pa-list-row.is-readonly:hover .pa-list-name,.pa-list-row.is-readonly:hover .pa-list-cell{opacity:.86}
.pa-ro-badge{display:inline-flex;align-items:center;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:500;border:1px solid var(--border);background:var(--soft);color:var(--muted);opacity:.82;flex:none}
.pa-card-ro{position:absolute;top:7px;right:7px;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:500;border:1px solid var(--border);background:color-mix(in srgb,var(--surface-solid) 86%,transparent);color:var(--muted);letter-spacing:.02em}
.pa-ro-banner{display:flex;align-items:center;gap:8px;padding:6px 14px;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--warning) 10%,var(--surface));font-size:12px;color:var(--text);flex:none}
.pa-list-cell{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.pa-more-wrap{display:flex;justify-content:center;padding:16px 0 6px}
.pa-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:240px;padding:32px;text-align:center;color:var(--muted)}
.pa-empty strong{color:var(--text);font-size:14px}
.pa-batch-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px;border-top:1px solid var(--border-strong);background:color-mix(in srgb,var(--primary) 10%,var(--surface-solid));flex:none;flex-wrap:wrap}
.pa-batch-info{font-size:12.5px;font-weight:600;color:var(--text)}
.pa-batch-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.pa-batch-actions button{min-height:28px;padding:4px 10px;font-size:12px}
.pa-danger-btn{color:var(--red)!important;border-color:color-mix(in srgb,var(--red) 40%,var(--border))!important}
.pa-danger-btn:hover:not(:disabled){background:color-mix(in srgb,var(--red) 14%,transparent)!important}
.pa-preview-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 14px;border-bottom:1px solid var(--border);flex:none;flex-wrap:wrap}
.pa-preview-title{display:flex;align-items:center;gap:8px;min-width:0;flex:1}
.pa-preview-title strong{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pa-preview-meta{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pa-preview-stage{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;position:relative;background:var(--bg)}
.pa-img-toolbar{display:flex;align-items:center;justify-content:center;gap:6px;padding:7px 12px;border-bottom:1px solid var(--border);background:var(--surface);flex:none;flex-wrap:wrap}
.pa-img-toolbar button{min-height:26px;padding:2px 9px;font-size:12px}
.pa-img-canvas{flex:1;min-height:0;overflow:hidden;display:flex;align-items:center;justify-content:center;position:relative;cursor:grab;user-select:none}
.pa-img-canvas.is-checker{background:repeating-conic-gradient(color-mix(in srgb,var(--text) 7%,transparent) 0% 25%,transparent 0% 50%) 50%/18px 18px}
.pa-img-canvas.is-dark{background:#101216}
.pa-img-canvas.is-light{background:#f2f4f7}
.pa-img-canvas img{max-width:92%;max-height:92%;object-fit:contain;transform-origin:center center;pointer-events:none}
.pa-code-wrap{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.pa-code-banner{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 14px;border-bottom:1px solid var(--border);background:color-mix(in srgb,var(--warning) 12%,var(--surface));font-size:12px;color:var(--text);flex:none}
.pa-code-scroll{flex:1;min-height:0;overflow:auto;padding:12px 0;background:var(--code);font:12.5px/1.6 "SFMono-Regular",Consolas,"Liberation Mono",Menlo,monospace}
.pa-code-line{display:grid;grid-template-columns:52px minmax(0,1fr);padding:0 14px 0 0}
.pa-code-ln{text-align:right;padding-right:14px;color:var(--muted);opacity:.58;user-select:none}
.pa-code-txt{white-space:pre;tab-size:2;overflow-wrap:normal}
.pa-model-frame{width:100%;height:100%;flex:1;min-height:320px;border:0;display:block;background:#182022}
.pa-media-center{flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;overflow:auto}
.pa-audio-card{width:min(520px,100%);padding:22px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface);display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}
.pa-audio-card audio{width:100%}
.pa-video-el{max-width:100%;max-height:calc(100dvh - 250px);border-radius:var(--radius-md);background:#000;box-shadow:0 12px 32px rgba(0,0,0,.35)}
.pa-info-card{width:min(480px,100%);padding:22px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface);display:flex;flex-direction:column;gap:10px}
.pa-info-card h3{margin:0;font-size:15px;overflow-wrap:anywhere}
.pa-info-kv{display:grid;grid-template-columns:84px minmax(0,1fr);gap:6px 10px;font-size:12.5px}
.pa-info-kv span:first-child{color:var(--muted)}
.pa-info-kv span:last-child{overflow-wrap:anywhere}
.pa-menu{position:fixed;z-index:1500;min-width:184px;padding:5px;border:1px solid var(--border-strong);border-radius:var(--radius-md);background:var(--surface-solid);box-shadow:0 16px 36px rgba(0,0,0,.42);display:flex;flex-direction:column;gap:2px}
.pa-menu[hidden]{display:none}
.pa-menu button{justify-content:space-between;width:100%;min-height:30px;padding:5px 10px;border:0;border-radius:6px;background:transparent;font-size:12.5px;font-weight:400;text-align:left}
.pa-menu button:hover:not(:disabled){background:var(--soft-hover)}
.pa-menu-sep{height:1px;background:var(--border);margin:3px 6px}
.pa-menu-kbd{font-size:11px;color:var(--muted)}
dialog.pa-dialog{width:460px;max-width:calc(100vw - 24px);padding:20px;border:1px solid var(--border-strong);border-radius:var(--radius-md);background:var(--surface-solid);color:var(--text)}
dialog.pa-dialog::backdrop{background:rgba(0,0,0,.55)}
.pa-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
.pa-dialog-head h2{margin:0;font-size:16px}
.pa-dialog-field{width:100%;height:34px;padding:0 10px;border:1px solid var(--border-strong);border-radius:var(--radius-sm);background:var(--bg);color:var(--text);font-size:13px;margin:6px 0 10px}
.pa-dialog-note{margin:6px 0;font-size:12px;color:var(--muted);line-height:1.5}
.pa-dialog-list{max-height:180px;overflow:auto;margin:8px 0 12px;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg);font-size:12px;display:flex;flex-direction:column;gap:4px}
.pa-dialog-list-item{display:flex;align-items:center;gap:6px;overflow-wrap:anywhere}
.pa-dialog-list-tag{padding:1px 5px;border-radius:4px;font-size:10px;background:color-mix(in srgb,var(--red) 16%,transparent);color:var(--red);flex:none}
.pa-picker-tree{max-height:240px;overflow:auto;margin:8px 0 10px;padding:6px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg)}
.pa-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
.pa-icon{width:16px;height:16px;flex:none;display:inline-block}
.pa-icon-folder{color:var(--pa-folder)}
.pa-icon-image{color:var(--pa-image)}
.pa-icon-code{color:var(--pa-code)}
.pa-icon-config{color:var(--pa-config)}
.pa-icon-model{color:var(--pa-model)}
.pa-icon-audio{color:var(--pa-audio)}
.pa-icon-video{color:var(--pa-video)}
.pa-icon-other{color:var(--pa-other)}
@media(max-width:860px){
  .pa-list-head,.pa-list-row{grid-template-columns:28px 34px minmax(0,1fr) 82px}
  .pa-list-head>:nth-child(4),.pa-list-row>:nth-child(4),.pa-list-head>:nth-child(6),.pa-list-row>:nth-child(6){display:none}
  .pa-scale{display:none}
}
@media(max-width:690px){
  .pa-tree-pane{position:absolute;top:0;bottom:0;left:0;z-index:20;width:min(80vw,280px)!important;box-shadow:10px 0 36px rgba(0,0,0,.45)}
  .pa-resizer{display:none}
}
`;

export const projectAssetsScript = String.raw`
const PA_PAGE_LIMIT = 100;
const PA_TREE_CACHE_MAX = 40;
const PA_KIND_LABELS = {
  folder: '文件夹',
  image: '图片',
  code: '代码/配置',
  model: '模型',
  audio: '音频',
  video: '视频',
  other: '其他',
};
const PA_CONFIG_EXTS = new Set(['.json','.xml','.prefab','.yaml','.yml','.toml','.ini','.meta']);

const pa = {
  projectKey: '',
  dir: '',
  previewFile: null,
  viewMode: 'grid',
  cardMin: 176,
  query: '',
  kind: 'all',
  sort: 'name',
  order: 'asc',
  showMeta: false,
  showHidden: false,
  showAll: false,
  selecting: false,
  selectedPaths: new Set(),
  lastClickedPath: '',
  treeHidden: false,
  treeWidth: 252,
  expanded: new Set(['']),
  treeCache: new Map(),
  treeLoading: new Set(),
  treeEpoch: 0,
  dirItems: [],
  dirTotal: 0,
  dirHasMore: false,
  dirReadOnly: false,
  dirTruncated: false,
  dirSortFallback: false,
  dirLoading: false,
  dirError: '',
  dirRequest: 0,
  previewRequest: 0,
  scrollByDir: new Map(),
  imgZoom: 1,
  imgPanX: 0,
  imgPanY: 0,
  imgBg: 0,
  thumbObserver: null,
  searchTimer: null,
  menuEl: null,
  keydownBound: false,
};

function paSvg(paths, cls) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  if (cls) svg.setAttribute('class', cls);
  paths.forEach(item => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', item[0]);
    Object.entries(item[1]).forEach(([k, v]) => el.setAttribute(k, v));
    svg.append(el);
  });
  return svg;
}

function paIsProjectEffect(entry) {
  return !entry.isDir && entry.ext === '.effect' && entry.path.startsWith('assets/');
}

function paKindLabel(entry) {
  return paIsProjectEffect(entry) ? '粒子特效' : (PA_KIND_LABELS[entry.kind] || '其他');
}

function paKindIcon(entry, big, openFolder) {
  const cls = (big ? 'pa-big-icon ' : 'pa-icon ');
  if (paIsProjectEffect(entry)) return paSvg(iconNodes.sparkles, cls + 'pa-icon-model');
  if (entry.isDir) {
    return paSvg(
      openFolder
        ? [['path', { d: 'm6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2' }]]
        : [['path', { d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }]],
      cls + 'pa-icon-folder'
    );
  }
  if (entry.kind === 'image') {
    return paSvg([
      ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }],
      ['circle', { cx: '9', cy: '9', r: '2' }],
      ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }],
    ], cls + 'pa-icon-image');
  }
  if (entry.kind === 'model') {
    return paSvg([
      ['path', { d: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z' }],
      ['path', { d: 'm3.3 7 8.7 5 8.7-5' }],
      ['path', { d: 'M12 22V12' }],
    ], cls + 'pa-icon-model');
  }
  if (entry.kind === 'audio') {
    return paSvg([
      ['path', { d: 'M9 18V5l12-2v13' }],
      ['circle', { cx: '6', cy: '18', r: '3' }],
      ['circle', { cx: '18', cy: '16', r: '3' }],
    ], cls + 'pa-icon-audio');
  }
  if (entry.kind === 'video') {
    return paSvg([
      ['rect', { x: '2', y: '4', width: '20', height: '16', rx: '2' }],
      ['path', { d: 'm10 9 5 3-5 3Z' }],
    ], cls + 'pa-icon-video');
  }
  if (entry.kind === 'code') {
    if (PA_CONFIG_EXTS.has((entry.ext || '').toLowerCase())) {
      return paSvg([
        ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }],
        ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }],
        ['path', { d: 'M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1' }],
        ['path', { d: 'M14 18a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1 1 1 0 0 1-1-1v-1a1 1 0 0 0-1-1' }],
      ], cls + 'pa-icon-config');
    }
    return paSvg([
      ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }],
      ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }],
      ['path', { d: 'm10 13-2 2 2 2' }],
      ['path', { d: 'm14 17 2-2-2-2' }],
    ], cls + 'pa-icon-code');
  }
  return paSvg([
    ['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }],
    ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }],
  ], cls + 'pa-icon-other');
}

function paChevronSvg() {
  return paSvg([['path', { d: 'm9 18 6-6-6-6' }]], '');
}

function paFormatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(2) + ' MB';
  return (bytes / 1073741824).toFixed(2) + ' GB';
}

function paFormatTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function paParentDir(rel) {
  if (!rel) return '';
  const idx = rel.lastIndexOf('/');
  return idx === -1 ? '' : rel.slice(0, idx);
}

function paBaseName(rel) {
  if (!rel) return currentProject()?.name || '项目根目录';
  const idx = rel.lastIndexOf('/');
  return idx === -1 ? rel : rel.slice(idx + 1);
}

function paFileUrl(rel, mtimeMs) {
  return projectPath(selected, '/assets/file') + '?path=' + encodeURIComponent(rel) + (mtimeMs ? '&v=' + encodeURIComponent(String(mtimeMs)) : '');
}

function paStopActiveMedia() {
  const view = $('view');
  if (!view) return;
  view.querySelectorAll('audio,video').forEach(el => {
    try {
      el.onerror = null;
      el.pause();
      el.removeAttribute('src');
      el.load();
    } catch (_) {}
  });
  view.querySelectorAll('iframe.pa-model-frame').forEach(frame => {
    try { frame.src = 'about:blank'; } catch (_) {}
    frame.remove();
  });
}

function paCloseMenu() {
  if (pa.menuEl) {
    pa.menuEl.hidden = true;
    pa.menuEl.replaceChildren();
  }
}

function cleanupProjectAssets() {
  paStopActiveMedia();
  paCloseMenu();
  document.querySelectorAll('dialog.pa-dialog[open]').forEach(dialog => dialog.close());
  pa.treeEpoch++;
  pa.dirRequest++;
  pa.previewRequest++;
  pa.treeLoading.clear();
  pa.dirLoading = false;
  if (pa.thumbObserver) {
    pa.thumbObserver.disconnect();
    pa.thumbObserver = null;
  }
  clearTimeout(pa.searchTimer);
}

function resetProjectAssetsState() {
  cleanupProjectAssets();
  pa.projectKey = '';
  pa.dir = '';
  pa.previewFile = null;
  pa.query = '';
  pa.kind = 'all';
  pa.selecting = false;
  pa.selectedPaths.clear();
  pa.lastClickedPath = '';
  pa.expanded = new Set(['']);
  pa.treeCache.clear();
  pa.treeLoading.clear();
  pa.dirItems = [];
  pa.dirTotal = 0;
  pa.dirHasMore = false;
  pa.dirReadOnly = false;
  pa.dirTruncated = false;
  pa.dirSortFallback = false;
  pa.dirLoading = false;
  pa.dirError = '';
  pa.scrollByDir.clear();
}

function paCacheSet(dir, entry) {
  if (pa.treeCache.has(dir)) pa.treeCache.delete(dir);
  pa.treeCache.set(dir, entry);
  while (pa.treeCache.size > PA_TREE_CACHE_MAX) {
    let victim = null;
    for (const candidate of pa.treeCache.keys()) {
      if (candidate !== '' && candidate !== pa.dir) {
        victim = candidate;
        break;
      }
    }
    if (victim === null) break;
    pa.treeCache.delete(victim);
  }
}

async function paFetchList(dir, opts = {}) {
  const params = new URLSearchParams();
  params.set('dir', dir);
  params.set('offset', String(opts.offset || 0));
  params.set('limit', String(opts.limit || PA_PAGE_LIMIT));
  if (opts.q) params.set('q', opts.q);
  if (opts.kind && opts.kind !== 'all') params.set('kind', opts.kind);
  if (opts.sort) params.set('sort', opts.sort);
  if (opts.order) params.set('order', opts.order);
  if (opts.showMeta) params.set('showMeta', '1');
  if (opts.showHidden) params.set('showHidden', '1');
  if (opts.showReadOnly) params.set('showReadOnly', '1');
  if (opts.dirsOnly) params.set('dirsOnly', '1');
  return api(projectPath(selected, '/assets/list') + '?' + params.toString());
}

async function paLoadTreeDir(dir, append = false) {
  const key = selected;
  const epoch = pa.treeEpoch;
  if (!key || pa.treeLoading.has(dir)) return;
  const cached = pa.treeCache.get(dir);
  const offset = append && cached ? cached.items.length : 0;
  pa.treeLoading.add(dir);
  paRenderTree();
  try {
    const res = await paFetchList(dir, {
      offset,
      limit: PA_PAGE_LIMIT,
      sort: 'name',
      order: 'asc',
      showMeta: pa.showMeta,
      showHidden: pa.showHidden,
      showReadOnly: pa.showAll,
    });
    if (epoch !== pa.treeEpoch || key !== selected || page !== 'project-assets') return;
    const merged = append && cached ? cached.items.concat(res.items) : res.items;
    paCacheSet(dir, { items: merged, total: res.total, hasMore: res.hasMore });
  } catch (error) {
    if (epoch === pa.treeEpoch && key === selected && page === 'project-assets') notify(error.message || '读取目录失败');
  } finally {
    if (epoch === pa.treeEpoch && key === selected) {
      pa.treeLoading.delete(dir);
      if (page === 'project-assets') paRenderTree();
    }
  }
}

function paReloadExpandedTree() {
  pa.treeEpoch++;
  pa.treeLoading.clear();
  pa.treeCache.clear();
  pa.expanded.forEach(d => void paLoadTreeDir(d, false));
}

async function paLoadCurrentDir(append = false) {
  const key = selected;
  if (!key) return;
  const reqId = ++pa.dirRequest;
  const offset = append ? pa.dirItems.length : 0;
  pa.dirLoading = true;
  pa.dirError = '';
  paRenderMain();
  try {
    const res = await paFetchList(pa.dir, {
      offset,
      limit: PA_PAGE_LIMIT,
      q: pa.query,
      kind: pa.kind,
      sort: pa.sort,
      order: pa.order,
      showMeta: pa.showMeta,
      showHidden: pa.showHidden,
      showReadOnly: pa.showAll,
    });
    if (reqId !== pa.dirRequest || key !== selected || page !== 'project-assets') return;
    if (!pa.showAll && res.dirReadOnly && pa.dir !== '') {
      pa.dirReadOnly = false;
      pa.dirLoading = false;
      paOpenDir('', true);
      return;
    }
    pa.dirItems = append ? pa.dirItems.concat(res.items) : res.items;
    pa.dirTotal = res.total;
    pa.dirHasMore = res.hasMore;
    pa.dirReadOnly = Boolean(res.dirReadOnly);
    pa.dirTruncated = Boolean(res.truncated);
    pa.dirSortFallback = Boolean(res.sortFallback);
    // Sync tree cache when viewing unfiltered default sort to avoid duplicate fetches.
    if (!pa.query && pa.kind === 'all' && pa.sort === 'name' && pa.order === 'asc') {
      paCacheSet(pa.dir, { items: pa.dirItems.slice(), total: res.total, hasMore: res.hasMore });
    }
  } catch (error) {
    if (reqId !== pa.dirRequest || key !== selected || page !== 'project-assets') return;
    pa.dirError = error.message || '读取目录失败';
  } finally {
    if (reqId === pa.dirRequest && key === selected && page === 'project-assets') {
      pa.dirLoading = false;
      paRenderTree();
      paRenderMain();
      if (!append) {
        const scrollHost = $('pa-content');
        const savedScroll = pa.scrollByDir.get(pa.dir) || 0;
        if (scrollHost && savedScroll > 0) scrollHost.scrollTop = savedScroll;
      }
    }
  }
}

function paExpandAncestors(dir) {
  pa.expanded.add('');
  if (!dir) return;
  const parts = dir.split('/');
  let acc = '';
  for (const part of parts) {
    acc = acc ? acc + '/' + part : part;
    pa.expanded.add(acc);
  }
}

function paOpenDir(dir, resetFilter = false) {
  paStopActiveMedia();
  paCloseMenu();
  const scrollHost = $('pa-content');
  if (scrollHost && !pa.previewFile) pa.scrollByDir.set(pa.dir, scrollHost.scrollTop);
  const changed = dir !== pa.dir;
  pa.dir = dir;
  pa.previewFile = null;
  if (changed) pa.dirReadOnly = false;
  if (changed || resetFilter) {
    pa.query = '';
    pa.kind = 'all';
    pa.selectedPaths.clear();
    pa.lastClickedPath = '';
    pa.selecting = false;
  }
  paExpandAncestors(dir);
  if (!pa.treeCache.has('')) void paLoadTreeDir('');
  const parts = dir ? dir.split('/') : [];
  let acc = '';
  for (const part of parts) {
    acc = acc ? acc + '/' + part : part;
    if (!pa.treeCache.has(acc)) void paLoadTreeDir(acc);
  }
  void paLoadCurrentDir(false);
}

function paOpenFile(entry) {
  paStopActiveMedia();
  paCloseMenu();
  const scrollHost = $('pa-content');
  if (scrollHost && !pa.previewFile) pa.scrollByDir.set(pa.dir, scrollHost.scrollTop);
  const parent = paParentDir(entry.path);
  const parentChanged = parent !== pa.dir;
  pa.dir = parent;
  pa.previewFile = entry;
  pa.imgZoom = 1;
  pa.imgPanX = 0;
  pa.imgPanY = 0;
  paExpandAncestors(parent);
  if (parentChanged) {
    pa.dirReadOnly = false;
    pa.selectedPaths.clear();
    pa.selecting = false;
    const reqId = ++pa.dirRequest;
    const key = selected;
    void paFetchList(parent, { offset: 0, limit: PA_PAGE_LIMIT, sort: pa.sort, order: pa.order, showMeta: pa.showMeta, showHidden: pa.showHidden, showReadOnly: pa.showAll })
      .then(res => {
        if (reqId === pa.dirRequest && key === selected && page === 'project-assets' && pa.dir === parent) {
          pa.dirItems = res.items;
          pa.dirTotal = res.total;
          pa.dirHasMore = res.hasMore;
          pa.dirReadOnly = Boolean(res.dirReadOnly);
          pa.dirTruncated = Boolean(res.truncated);
          pa.dirSortFallback = Boolean(res.sortFallback);
          paRenderMain();
        }
      })
      .catch(() => {});
  }
  paRenderTree();
  paRenderMain();
}

function paRefreshDirs(dirs) {
  const unique = Array.from(new Set(dirs.filter(d => typeof d === 'string')));
  unique.forEach(d => pa.treeCache.delete(d));
  unique.forEach(d => {
    if (pa.expanded.has(d)) void paLoadTreeDir(d, false);
  });
  if (!pa.previewFile || unique.includes(pa.dir)) {
    void paLoadCurrentDir(false);
  }
}

async function paCopyText(value, label) {
  try {
    await navigator.clipboard.writeText(value);
    notify('已复制' + label + '：' + (value.length > 60 ? value.slice(0, 57) + '…' : value), 'success');
  } catch (_) {
    window.prompt('复制' + label, value);
  }
}

async function paReveal(rel) {
  try {
    await api(projectPath(selected, '/assets/reveal'), { method: 'POST', body: { path: rel } });
  } catch (error) {
    notify(error.message || '打开系统文件管理器失败');
  }
}

function paCreateDialog(title) {
  const dialog = node('dialog', undefined, 'pa-dialog');
  dialog.dataset.projectKey = selected;
  const head = node('div', undefined, 'pa-dialog-head');
  const close = button('×', () => dialog.close());
  close.className = 'dialog-close-icon';
  close.setAttribute('aria-label', '关闭');
  head.append(node('h2', title), close);
  dialog.append(head);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  return dialog;
}

function paOpenMkdirDialog(targetDir) {
  const dialog = paCreateDialog('新建文件夹');
  const loc = targetDir ? targetDir : '项目根目录';
  dialog.append(node('p', '位置：' + loc, 'pa-dialog-note'));
  const input = node('input', undefined, 'pa-dialog-field');
  input.type = 'text';
  input.placeholder = '输入文件夹名称';
  input.setAttribute('aria-label', '文件夹名称');
  const err = node('p', '', 'pa-dialog-note');
  err.style.color = 'var(--red)';
  const submit = button('创建', async () => {
    const name = input.value.trim();
    if (!name) { err.textContent = '请输入文件夹名称。'; input.focus(); return; }
    const reqKey = selected;
    submit.disabled = true;
    err.textContent = '';
    try {
      await api(projectPath(reqKey, '/assets/mkdir'), { method: 'POST', body: { dir: targetDir, name } });
      if (reqKey !== selected) return;
      dialog.close();
      notify('已创建文件夹：' + name, 'success');
      pa.expanded.add(targetDir);
      paRefreshDirs([targetDir]);
    } catch (error) {
      if (reqKey !== selected) return;
      err.textContent = error.message || '创建失败';
      submit.disabled = false;
    }
  }, { className: 'primary' });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit.click(); } });
  const actions = node('div', undefined, 'pa-dialog-actions');
  actions.append(button('取消', () => dialog.close()), submit);
  dialog.append(input, err, actions);
  dialog.showModal();
  input.focus();
}

function paOpenRenameDialog(entry) {
  const dialog = paCreateDialog('重命名');
  dialog.append(node('p', '当前路径：' + entry.path, 'pa-dialog-note'));
  const input = node('input', undefined, 'pa-dialog-field');
  input.type = 'text';
  input.value = entry.name;
  input.setAttribute('aria-label', '新名称');
  if (entry.hasMeta) {
    dialog.append(node('p', '检测到同名 ' + entry.name + '.meta，重命名时将自动同步更新以保留资源 UUID。', 'pa-dialog-note'));
  }
  const err = node('p', '', 'pa-dialog-note');
  err.style.color = 'var(--red)';
  const submit = button('确认重命名', async () => {
    const newName = input.value.trim();
    if (!newName) { err.textContent = '请输入新名称。'; input.focus(); return; }
    if (newName === entry.name) { dialog.close(); return; }
    const reqKey = selected;
    submit.disabled = true;
    err.textContent = '';
    try {
      const res = await api(projectPath(reqKey, '/assets/rename'), {
        method: 'POST',
        body: { path: entry.path, newName, withMeta: true },
      });
      if (reqKey !== selected) return;
      dialog.close();
      notify('已重命名为 ' + newName + (res.metaRenamed ? '（含 .meta）' : ''), 'success');
      const parent = paParentDir(entry.path);
      if (pa.previewFile && pa.previewFile.path === entry.path) {
        const nextExt = newName.includes('.') ? '.' + newName.split('.').pop().toLowerCase() : '';
        pa.previewFile = Object.assign({}, pa.previewFile, { name: newName, path: res.to, ext: nextExt });
      }
      if (pa.dir === entry.path) pa.dir = res.to;
      else if (pa.dir.startsWith(entry.path + '/')) pa.dir = res.to + pa.dir.slice(entry.path.length);
      pa.selectedPaths.delete(entry.path);
      paRefreshDirs([parent, paParentDir(res.to)]);
      if (pa.previewFile) paRenderMain();
    } catch (error) {
      if (reqKey !== selected) return;
      err.textContent = error.message || '重命名失败';
      submit.disabled = false;
    }
  }, { className: 'primary' });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit.click(); } });
  const actions = node('div', undefined, 'pa-dialog-actions');
  actions.append(button('取消', () => dialog.close()), submit);
  dialog.append(input, err, actions);
  dialog.showModal();
  input.focus();
  const dot = !entry.isDir ? entry.name.lastIndexOf('.') : -1;
  input.setSelectionRange(0, dot > 0 ? dot : entry.name.length);
}

function paOpenMoveDialog(entries) {
  const paths = entries.map(e => e.path);
  const hasMetaCount = entries.filter(e => e.hasMeta).length;
  const dialog = paCreateDialog('移动到目标目录');
  dialog.append(node('p', '已选择 ' + paths.length + ' 项' + (hasMetaCount ? '（含 ' + hasMetaCount + ' 个配对 .meta，将同步移动）' : '') + '。请选择目标目录：', 'pa-dialog-note'));

  let chosenDir = pa.dir;
  const chosenLabel = node('p', '', 'pa-dialog-note');
  const treeHost = node('div', undefined, 'pa-picker-tree');
  const pickerExpanded = new Set(['']);
  const pickerCache = new Map();
  const pickerLoading = new Set();
  const err = node('p', '', 'pa-dialog-note');
  err.style.color = 'var(--red)';

  const isInvalidTarget = (dir, readonlyDir) =>
    Boolean(readonlyDir) ||
    entries.some(e => e.isDir && (dir === e.path || dir.startsWith(e.path + '/')));

  let chosenReadOnly = pa.dirReadOnly;
  const updateChosenLabel = () => {
    chosenLabel.textContent = '目标目录：' + (chosenDir ? chosenDir : '项目根目录') + (chosenReadOnly ? '（只读，不可移入）' : '');
    submit.disabled = isInvalidTarget(chosenDir, chosenReadOnly);
  };

  async function loadPickerDir(dir, append = false) {
    const reqKey = selected;
    if (pickerLoading.has(dir)) return;
    const cached = pickerCache.get(dir);
    if (!append && cached) return;
    const offset = append && cached ? cached.items.length : 0;
    pickerLoading.add(dir);
    renderPickerTree();
    try {
      const res = await paFetchList(dir, { offset, limit: 200, dirsOnly: true, sort: 'name', order: 'asc' });
      if (reqKey !== selected || !dialog.isConnected) return;
      const merged = append && cached ? cached.items.concat(res.items) : res.items;
      pickerCache.set(dir, { items: merged, total: res.total, hasMore: Boolean(res.hasMore) });
    } catch (_) {
      if (reqKey !== selected || !dialog.isConnected) return;
      if (!cached) pickerCache.set(dir, { items: [], total: 0, hasMore: false });
    } finally {
      pickerLoading.delete(dir);
      if (reqKey === selected && dialog.isConnected) renderPickerTree();
    }
  }

  function renderPickerTree() {
    const frag = document.createDocumentFragment();
    const renderNode = (dir, name, depth, hasChildren, readonlyDir) => {
      const row = node('div', undefined, 'pa-tree-row' + (chosenDir === dir ? ' is-active' : ''));
      row.style.paddingLeft = (6 + depth * 16) + 'px';
      const invalid = isInvalidTarget(dir, readonlyDir);
      if (invalid) row.style.opacity = '.42';
      const chev = node('button', undefined, 'pa-tree-chevron' + (pickerExpanded.has(dir) ? ' is-open' : '') + (hasChildren === false ? ' is-empty' : ''));
      chev.type = 'button';
      chev.append(paChevronSvg());
      chev.addEventListener('click', e => {
        e.stopPropagation();
        if (pickerExpanded.has(dir)) pickerExpanded.delete(dir);
        else {
          pickerExpanded.add(dir);
          void loadPickerDir(dir, false);
        }
        renderPickerTree();
      });
      row.append(chev, paKindIcon({ isDir: true }, false, pickerExpanded.has(dir)), node('span', name, 'pa-tree-label'));
      if (readonlyDir) row.append(node('span', '只读', 'pa-ro-badge'));
      row.addEventListener('click', () => {
        if (invalid) return;
        chosenDir = dir;
        chosenReadOnly = Boolean(readonlyDir);
        updateChosenLabel();
        renderPickerTree();
      });
      frag.append(row);
      if (pickerExpanded.has(dir)) {
        const cached = pickerCache.get(dir);
        if (!cached) {
          const loading = node('div', '读取中…', 'pa-dialog-note');
          loading.style.paddingLeft = (26 + depth * 16) + 'px';
          frag.append(loading);
        } else {
          cached.items.forEach(child => renderNode(child.path, child.name, depth + 1, child.hasChildren, child.readonly));
          if (cached.hasMore) {
            const moreBtn = button(
              pickerLoading.has(dir) ? '加载中…' : '加载更多（' + cached.items.length + ' / ' + cached.total + '）',
              () => void loadPickerDir(dir, true),
              { className: 'pa-tree-more' }
            );
            moreBtn.style.marginLeft = (26 + depth * 16) + 'px';
            moreBtn.disabled = pickerLoading.has(dir);
            frag.append(moreBtn);
          }
        }
      }
    };
    renderNode('', currentProject()?.name || '项目根目录', 0, true, false);
    replace(treeHost, [frag]);
  }

  const submit = button('移动到此处', async () => {
    if (isInvalidTarget(chosenDir, chosenReadOnly)) return;
    const reqKey = selected;
    submit.disabled = true;
    err.textContent = '';
    try {
      const res = await api(projectPath(reqKey, '/assets/move'), {
        method: 'POST',
        body: { paths, targetDir: chosenDir, withMeta: true },
      });
      if (reqKey !== selected) return;
      dialog.close();
      const movedCount = (res.moved || []).length;
      const errCount = (res.errors || []).length;
      if (movedCount && !errCount) {
        notify('已移动 ' + movedCount + ' 项到 ' + (chosenDir || '项目根目录'), 'success');
      } else if (movedCount && errCount) {
        notify('已移动 ' + movedCount + ' 项，' + errCount + ' 项失败：' + res.errors[0].error, 'warning');
      } else if (errCount) {
        notify('移动失败：' + res.errors[0].error, 'error');
      }
      const affected = new Set([chosenDir, pa.dir]);
      paths.forEach(p => affected.add(paParentDir(p)));
      if (pa.previewFile) {
        const movedPreview = (res.moved || []).find(m => m.from === pa.previewFile.path);
        if (movedPreview) {
          pa.previewFile = Object.assign({}, pa.previewFile, { path: movedPreview.to });
          pa.dir = paParentDir(movedPreview.to);
        }
      }
      pa.selectedPaths.clear();
      pa.selecting = false;
      paRefreshDirs(Array.from(affected));
    } catch (error) {
      if (reqKey !== selected) return;
      err.textContent = error.message || '移动失败';
      submit.disabled = false;
    }
  }, { className: 'primary' });

  const actions = node('div', undefined, 'pa-dialog-actions');
  actions.append(button('取消', () => dialog.close()), submit);
  dialog.append(treeHost, chosenLabel, err, actions);
  updateChosenLabel();
  renderPickerTree();
  dialog.showModal();
  void loadPickerDir('', false);
}

function paOpenDeleteDialog(entries) {
  const paths = entries.map(e => e.path);
  const dirCount = entries.filter(e => e.isDir).length;
  const metaCount = entries.filter(e => e.hasMeta).length;
  const dialog = paCreateDialog('确认永久删除');
  dialog.append(
    node(
      'p',
      '即将永久删除以下 ' + paths.length + ' 项' + (dirCount ? '（包含 ' + dirCount + ' 个文件夹及其内部全部内容）' : '') + '。此操作不可撤销，如需恢复请使用 Git。',
      'pa-dialog-note'
    )
  );
  if (metaCount) {
    dialog.append(node('p', '将同时删除 ' + metaCount + ' 个配对的 .meta 文件。', 'pa-dialog-note'));
  }
  const list = node('div', undefined, 'pa-dialog-list');
  entries.slice(0, 12).forEach(entry => {
    const row = node('div', undefined, 'pa-dialog-list-item');
    row.append(paKindIcon(entry, false, false), node('span', entry.path));
    if (entry.isDir) row.append(node('span', '文件夹', 'pa-dialog-list-tag'));
    list.append(row);
  });
  if (entries.length > 12) {
    list.append(node('div', '… 以及其余 ' + (entries.length - 12) + ' 项', 'pa-dialog-note'));
  }
  const err = node('p', '', 'pa-dialog-note');
  err.style.color = 'var(--red)';
  const submit = button('确认永久删除', async () => {
    const reqKey = selected;
    submit.disabled = true;
    err.textContent = '';
    try {
      const res = await api(projectPath(reqKey, '/assets/delete'), {
        method: 'POST',
        body: { paths, withMeta: true },
      });
      if (reqKey !== selected) return;
      dialog.close();
      const deleted = res.deleted || [];
      const errors = res.errors || [];
      if (deleted.length && !errors.length) {
        notify('已删除 ' + deleted.length + ' 项', 'success');
      } else if (deleted.length && errors.length) {
        notify('已删除 ' + deleted.length + ' 项，' + errors.length + ' 项失败：' + errors[0].error, 'warning');
      } else if (errors.length) {
        notify('删除失败：' + errors[0].error, 'error');
      }
      const deletedSet = new Set(deleted.map(d => d.path));
      const affected = new Set([pa.dir]);
      deleted.forEach(d => {
        affected.add(paParentDir(d.path));
        pa.treeCache.delete(d.path);
        pa.expanded.delete(d.path);
      });
      if (pa.previewFile && Array.from(deletedSet).some(p => pa.previewFile.path === p || pa.previewFile.path.startsWith(p + '/'))) {
        paStopActiveMedia();
        pa.previewFile = null;
      }
      if (Array.from(deletedSet).some(p => pa.dir === p || pa.dir.startsWith(p + '/'))) {
        pa.dir = '';
      }
      pa.selectedPaths.clear();
      pa.selecting = false;
      paRefreshDirs(Array.from(affected));
    } catch (error) {
      if (reqKey !== selected) return;
      err.textContent = error.message || '删除失败';
      submit.disabled = false;
    }
  }, { className: 'pa-danger-btn' });
  const actions = node('div', undefined, 'pa-dialog-actions');
  actions.append(button('取消', () => dialog.close()), submit);
  dialog.append(list, err, actions);
  dialog.showModal();
}

function paShowContextMenu(x, y, entry, areaDir) {
  if (!pa.menuEl) {
    pa.menuEl = node('div', undefined, 'pa-menu');
    pa.menuEl.setAttribute('role', 'menu');
    pa.menuEl.hidden = true;
    document.body.append(pa.menuEl);
  }
  const menu = pa.menuEl;
  const items = [];
  const addItem = (label, fn, opts = {}) => {
    const btn = node('button', undefined, opts.danger ? 'pa-danger-btn' : undefined);
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.append(node('span', label));
    if (opts.kbd) btn.append(node('span', opts.kbd, 'pa-menu-kbd'));
    if (opts.disabled) btn.disabled = true;
    btn.addEventListener('click', () => { paCloseMenu(); fn(); });
    items.push(btn);
  };
  const addSep = () => items.push(node('div', undefined, 'pa-menu-sep'));
  const rootPath = currentProject()?.path || '';
  const absOf = rel => rootPath ? rootPath.replace(/[\\/]+$/, '') + '/' + rel : rel;

  if (entry) {
    const batchSelected = pa.selectedPaths.has(entry.path) && pa.selectedPaths.size > 1;
    const batchEntries = batchSelected
      ? pa.dirItems.filter(it => pa.selectedPaths.has(it.path))
      : [entry];
    const isProtected = entry.path === '.project' || entry.path === '.git';
    const isReadOnly = Boolean(entry.readonly) || isProtected;

    if (!batchSelected) {
      addItem(entry.isDir ? '打开文件夹' : '预览文件', () => (entry.isDir ? paOpenDir(entry.path) : paOpenFile(entry)));
      if (paIsProjectEffect(entry)) addItem('在粒子中查看', () => navigate('particles', { effectPath: entry.path }));
      if (!isReadOnly) {
        addSep();
        addItem('复制文件名', () => void paCopyText(entry.name, '文件名'));
        addItem('复制相对路径', () => void paCopyText(entry.path, '相对路径'));
        addItem('复制绝对路径', () => void paCopyText(absOf(entry.path), '绝对路径'));
        addSep();
        addItem('重命名', () => paOpenRenameDialog(entry), { kbd: 'F2' });
        addItem('移动到…', () => paOpenMoveDialog([entry]));
      }
      addSep();
      addItem('在文件管理器中显示', () => void paReveal(entry.path));
      if (entry.isDir && !isReadOnly) addItem('在此新建文件夹', () => paOpenMkdirDialog(entry.path));
      if (!isReadOnly) {
        addSep();
        addItem('删除', () => paOpenDeleteDialog([entry]), { danger: true });
      }
    } else {
      const hasReadOnly = batchEntries.some(e => e.readonly || e.path === '.project' || e.path === '.git');
      if (hasReadOnly) {
        addItem('所选包含只读项（不可复制/移动/删除）', () => {}, { disabled: true });
      } else {
        addItem('复制已选 ' + batchEntries.length + ' 项相对路径', () => void paCopyText(batchEntries.map(e => e.path).join('\n'), '相对路径'));
        addItem('移动已选 ' + batchEntries.length + ' 项…', () => paOpenMoveDialog(batchEntries));
        addSep();
        addItem('删除已选 ' + batchEntries.length + ' 项', () => paOpenDeleteDialog(batchEntries), { danger: true });
      }
    }
  } else {
    const dir = areaDir || '';
    if (!pa.dirReadOnly) addItem('新建文件夹', () => paOpenMkdirDialog(dir));
    addItem('在文件管理器中显示当前目录', () => void paReveal(dir));
    addItem('刷新当前目录', () => paRefreshDirs([dir]));
  }

  replace(menu, items);
  menu.hidden = false;
  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
}

function paToggleSelection(entry, event) {
  if (event && event.shiftKey && pa.lastClickedPath) {
    const ids = pa.dirItems.map(i => i.path);
    const a = ids.indexOf(pa.lastClickedPath);
    const b = ids.indexOf(entry.path);
    if (a !== -1 && b !== -1) {
      const [start, end] = a < b ? [a, b] : [b, a];
      for (let i = start; i <= end; i++) pa.selectedPaths.add(ids[i]);
      pa.selecting = true;
      paRenderMain();
      return;
    }
  }
  if (pa.selectedPaths.has(entry.path)) pa.selectedPaths.delete(entry.path);
  else pa.selectedPaths.add(entry.path);
  pa.lastClickedPath = entry.path;
  pa.selecting = pa.selectedPaths.size > 0 || pa.selecting;
  paRenderMain();
}

function paEnsureThumbObserver() {
  if (pa.thumbObserver) pa.thumbObserver.disconnect();
  const scrollRoot = $('pa-content');
  if (!scrollRoot || typeof IntersectionObserver === 'undefined') return null;
  pa.thumbObserver = new IntersectionObserver(
    entries => {
      for (const hit of entries) {
        if (!hit.isIntersecting) continue;
        const img = hit.target;
        if (!img.isConnected) continue;
        pa.thumbObserver.unobserve(img);
        const src = img.dataset.src;
        if (src && !img.getAttribute('src')) img.src = src;
      }
    },
    { root: scrollRoot, rootMargin: '220px' }
  );
  return pa.thumbObserver;
}

function paRenderTree() {
  const host = $('pa-tree-scroll');
  if (!host) return;
  const frag = document.createDocumentFragment();

  const renderDirChildren = (dir, depth) => {
    if (!pa.expanded.has(dir)) return;
    const cached = pa.treeCache.get(dir);
    if (!cached) {
      if (pa.treeLoading.has(dir)) {
        const msg = node('div', '读取中…', 'pa-dialog-note');
        msg.style.paddingLeft = (22 + depth * 14) + 'px';
        frag.append(msg);
      }
      return;
    }
    if (!cached.items.length) {
      const empty = node('div', '空文件夹', 'pa-dialog-note');
      empty.style.paddingLeft = (22 + depth * 14) + 'px';
      frag.append(empty);
      return;
    }
    cached.items.forEach(entry => {
      const active = pa.previewFile ? pa.previewFile.path === entry.path : pa.dir === entry.path && entry.isDir;
      const open = entry.isDir && pa.expanded.has(entry.path);
      const row = node('div', undefined, 'pa-tree-row' + (active ? ' is-active' : '') + (entry.readonly ? ' is-readonly' : ''));
      row.style.paddingLeft = (6 + depth * 14) + 'px';
      row.title = entry.path;
      const chev = node('button', undefined, 'pa-tree-chevron' + (open ? ' is-open' : '') + (!entry.isDir || entry.hasChildren === false ? ' is-empty' : ''));
      chev.type = 'button';
      chev.setAttribute('aria-label', open ? '收起文件夹' : '展开文件夹');
      chev.append(paChevronSvg());
      if (entry.isDir) {
        chev.addEventListener('click', e => {
          e.stopPropagation();
          if (pa.expanded.has(entry.path)) pa.expanded.delete(entry.path);
          else {
            pa.expanded.add(entry.path);
            if (!pa.treeCache.has(entry.path)) void paLoadTreeDir(entry.path, false);
          }
          paRenderTree();
        });
      }
      row.append(chev, paKindIcon(entry, false, open), node('span', entry.name, 'pa-tree-label'));
      if (entry.readonly) row.append(node('span', '只读', 'pa-ro-badge'));
      row.addEventListener('click', () => {
        if (entry.isDir) paOpenDir(entry.path);
        else paOpenFile(entry);
      });
      row.addEventListener('contextmenu', e => {
        e.preventDefault();
        paShowContextMenu(e.clientX, e.clientY, entry, entry.isDir ? entry.path : paParentDir(entry.path));
      });
      frag.append(row);
      if (entry.isDir && open) renderDirChildren(entry.path, depth + 1);
    });
    if (cached.hasMore) {
      const more = button('加载更多（' + cached.items.length + '/' + cached.total + '）', () => void paLoadTreeDir(dir, true), { className: 'pa-tree-more' });
      more.style.marginLeft = (20 + depth * 14) + 'px';
      frag.append(more);
    }
  };

  // Root node
  const rootOpen = pa.expanded.has('');
  const rootRow = node('div', undefined, 'pa-tree-row' + (!pa.previewFile && pa.dir === '' ? ' is-active' : ''));
  rootRow.style.paddingLeft = '6px';
  const rootChev = node('button', undefined, 'pa-tree-chevron' + (rootOpen ? ' is-open' : ''));
  rootChev.type = 'button';
  rootChev.setAttribute('aria-label', rootOpen ? '收起根目录' : '展开根目录');
  rootChev.append(paChevronSvg());
  rootChev.addEventListener('click', e => {
    e.stopPropagation();
    if (pa.expanded.has('')) pa.expanded.delete('');
    else {
      pa.expanded.add('');
      if (!pa.treeCache.has('')) void paLoadTreeDir('', false);
    }
    paRenderTree();
  });
  rootRow.append(rootChev, paKindIcon({ isDir: true }, false, rootOpen), node('span', currentProject()?.name || '项目根目录', 'pa-tree-label'));
  rootRow.addEventListener('click', () => paOpenDir(''));
  rootRow.addEventListener('contextmenu', e => {
    e.preventDefault();
    paShowContextMenu(e.clientX, e.clientY, null, '');
  });
  frag.append(rootRow);
  renderDirChildren('', 1);
  replace(host, [frag]);
}

function paRenderBreadcrumb(host) {
  const parts = pa.dir ? pa.dir.split('/') : [];
  const nodes = [];
  const rootBtn = button(currentProject()?.name || '项目根目录', () => paOpenDir(''), {
    className: 'pa-crumb-btn' + (!pa.previewFile && parts.length === 0 ? ' is-current' : ''),
  });
  nodes.push(rootBtn);
  let acc = '';
  parts.forEach((part, idx) => {
    nodes.push(node('span', '/', 'pa-crumb-sep'));
    acc = acc ? acc + '/' + part : part;
    const target = acc;
    nodes.push(
      button(part, () => paOpenDir(target), {
        className: 'pa-crumb-btn' + (!pa.previewFile && idx === parts.length - 1 ? ' is-current' : ''),
      })
    );
  });
  if (pa.previewFile) {
    nodes.push(node('span', '/', 'pa-crumb-sep'));
    nodes.push(node('span', pa.previewFile.name, 'pa-crumb-btn is-current'));
  }
  replace(host, nodes);
}

function paBuildImagePreview(entry, stage) {
  const toolbar = node('div', undefined, 'pa-img-toolbar');
  const bgNames = ['棋盘底', '深色底', '浅色底'];
  const bgClasses = ['is-checker', 'is-dark', 'is-light'];
  const zoomLabel = node('span', '100%', 'pa-preview-meta');
  const canvas = node('div', undefined, 'pa-img-canvas ' + bgClasses[pa.imgBg]);
  const loading = node('span', '正在加载图片…', 'pa-preview-meta');
  canvas.append(loading);

  const img = node('img');
  img.alt = entry.name;
  img.decoding = 'async';

  const applyTransform = () => {
    img.style.transform = 'translate(' + pa.imgPanX + 'px,' + pa.imgPanY + 'px) scale(' + pa.imgZoom + ')';
    zoomLabel.textContent = Math.round(pa.imgZoom * 100) + '%';
  };
  const setZoom = next => {
    pa.imgZoom = Math.max(0.1, Math.min(8, next));
    if (pa.imgZoom <= 1) { pa.imgPanX = 0; pa.imgPanY = 0; }
    applyTransform();
  };

  const bgBtn = button(bgNames[pa.imgBg], () => {
    pa.imgBg = (pa.imgBg + 1) % 3;
    canvas.className = 'pa-img-canvas ' + bgClasses[pa.imgBg];
    bgBtn.textContent = bgNames[pa.imgBg];
  });
  toolbar.append(
    button('−', () => setZoom(pa.imgZoom * 0.8)),
    zoomLabel,
    button('+', () => setZoom(pa.imgZoom * 1.25)),
    button('适应', () => { pa.imgZoom = 1; pa.imgPanX = 0; pa.imgPanY = 0; applyTransform(); }),
    button('原始 1:1', () => {
      if (img.naturalWidth && canvas.clientWidth) {
        const fitW = Math.min(canvas.clientWidth * 0.92, img.naturalWidth);
        const ratio = img.naturalWidth / Math.max(fitW, 1);
        setZoom(Math.max(1, ratio));
      } else setZoom(1);
    }),
    bgBtn
  );

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    setZoom(pa.imgZoom * (e.deltaY > 0 ? 0.9 : 1.12));
  }, { passive: false });
  let dragging = false;
  canvas.addEventListener('pointerdown', e => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', e => {
    if (!dragging) return;
    pa.imgPanX += e.movementX;
    pa.imgPanY += e.movementY;
    applyTransform();
  });
  const stopDrag = () => { dragging = false; canvas.style.cursor = 'grab'; };
  canvas.addEventListener('pointerup', stopDrag);
  canvas.addEventListener('pointercancel', stopDrag);

  img.addEventListener('load', () => {
    loading.remove();
    if (!img.isConnected) canvas.append(img);
    applyTransform();
  }, { once: true });
  img.addEventListener('error', () => {
    replace(canvas, [paBuildFallbackCard(entry, '图片无法加载或超过预览上限（16 MiB / 1677 万像素）。')]);
  }, { once: true });
  img.src = paFileUrl(entry.path, entry.mtimeMs);

  stage.append(toolbar, canvas);
}

function paBuildFallbackCard(entry, reason) {
  const wrap = node('div', undefined, 'pa-media-center');
  const card = node('div', undefined, 'pa-info-card');
  const head = node('div', undefined, 'pa-preview-title');
  head.append(paKindIcon(entry, false, false), node('h3', entry.name));
  const kv = node('div', undefined, 'pa-info-kv');
  const addRow = (k, v) => { if (v) kv.append(node('span', k), node('span', v)); };
  addRow('相对路径', entry.path);
  addRow('类型', paKindLabel(entry) + (entry.ext ? ' (' + entry.ext + ')' : ''));
  addRow('大小', paFormatSize(entry.size));
  if (entry.width && entry.height) addRow('尺寸', entry.width + ' × ' + entry.height + ' px');
  addRow('修改时间', paFormatTime(entry.mtimeMs));
  addRow('配对 Meta', entry.hasMeta ? entry.name + '.meta' : '无');
  card.append(head, node('p', reason, 'pa-dialog-note'), kv);
  const actions = node('div', undefined, 'pa-top-actions');
  const effect = paIsProjectEffect(entry);
  if (effect) actions.append(button('在粒子中查看', () => navigate('particles', { effectPath: entry.path }), { icon: 'sparkles', className: 'primary' }));
  actions.append(button('在文件管理器中显示', () => void paReveal(entry.path), { className: effect ? '' : 'primary' }));
  if (!entry.readonly) actions.append(button('复制相对路径', () => void paCopyText(entry.path, '相对路径')));
  card.append(actions);
  wrap.append(card);
  return wrap;
}

async function paBuildTextPreview(entry, stage) {
  const reqId = ++pa.previewRequest;
  const wrap = node('div', undefined, 'pa-code-wrap');
  wrap.append(node('div', '正在读取文件内容…', 'pa-empty'));
  stage.append(wrap);
  try {
    const res = await api(projectPath(selected, '/assets/text') + '?path=' + encodeURIComponent(entry.path));
    if (reqId !== pa.previewRequest || page !== 'project-assets') return;
    if (res.binary) {
      replace(stage, [paBuildFallbackCard(entry, '检测到二进制内容，暂不按文本预览。')]);
      return;
    }
    const children = [];
    if (res.truncated) {
      const banner = node('div', undefined, 'pa-code-banner');
      banner.append(
        node('span', '文件较大（' + paFormatSize(res.size) + '），为保证页面流畅仅预览前 ' + paFormatSize(res.previewBytes) + '。')
      );
      if (!entry.readonly && !res.readonly) {
        banner.append(button('复制当前片段', () => void paCopyText(res.content, '文件内容')));
      }
      children.push(banner);
    }
    const scroll = node('div', undefined, 'pa-code-scroll');
    const lines = res.content.split('\n');
    const frag = document.createDocumentFragment();
    const maxRenderLines = 4000;
    const slice = lines.slice(0, maxRenderLines);
    slice.forEach((line, index) => {
      const row = node('div', undefined, 'pa-code-line');
      row.append(node('span', String(index + 1), 'pa-code-ln'), node('span', line, 'pa-code-txt'));
      frag.append(row);
    });
    if (lines.length > maxRenderLines) {
      const tail = node('div', '… 其余 ' + (lines.length - maxRenderLines) + ' 行已省略，请在本地代码编辑器中查看完整文件。', 'pa-dialog-note');
      tail.style.padding = '10px 14px';
      frag.append(tail);
    }
    scroll.append(frag);
    children.push(scroll);
    replace(wrap, children);
  } catch (error) {
    if (reqId !== pa.previewRequest || page !== 'project-assets') return;
    replace(stage, [paBuildFallbackCard(entry, error.message || '读取文本失败。')]);
  }
}

function paRenderPreview(mainHost) {
  const entry = pa.previewFile;
  const files = pa.dirItems.filter(i => !i.isDir);
  const idx = files.findIndex(f => f.path === entry.path);
  const isReadOnly = Boolean(entry.readonly) || entry.path === '.project' || entry.path === '.git';

  const bar = node('div', undefined, 'pa-preview-bar');
  const titleWrap = node('div', undefined, 'pa-preview-title');
  const backBtn = button('返回目录', () => {
    paStopActiveMedia();
    pa.previewFile = null;
    paRenderTree();
    paRenderMain();
    const scrollHost = $('pa-content');
    const saved = pa.scrollByDir.get(pa.dir) || 0;
    if (scrollHost && saved > 0) scrollHost.scrollTop = saved;
  }, { icon: 'arrowLeft', iconOnly: true, className: 'pa-icon-btn' });
  const metaParts = [paKindLabel(entry), paFormatSize(entry.size)];
  if (entry.width && entry.height) metaParts.push(entry.width + ' × ' + entry.height);
  if (entry.hasMeta) metaParts.push('含 .meta');
  titleWrap.append(
    backBtn,
    paKindIcon(entry, false, false),
    node('strong', entry.name),
    node('span', metaParts.join(' · '), 'pa-preview-meta')
  );
  if (isReadOnly) titleWrap.append(node('span', '只读', 'pa-ro-badge'));

  const actions = node('div', undefined, 'pa-top-actions');
  const prevBtn = button('上一个', () => { if (idx > 0) paOpenFile(files[idx - 1]); });
  prevBtn.disabled = idx <= 0;
  const nextBtn = button('下一个', () => { if (idx >= 0 && idx < files.length - 1) paOpenFile(files[idx + 1]); });
  nextBtn.disabled = idx < 0 || idx >= files.length - 1;
  actions.append(prevBtn, nextBtn);
  if (!isReadOnly) actions.append(button('复制路径', () => void paCopyText(entry.path, '相对路径')));
  actions.append(button('在文件管理器中显示', () => void paReveal(entry.path)));
  if (!isReadOnly) {
    actions.append(
      button('重命名', () => paOpenRenameDialog(entry)),
      button('移动', () => paOpenMoveDialog([entry])),
      button('删除', () => paOpenDeleteDialog([entry]), { className: 'pa-danger-btn' })
    );
  }
  bar.append(titleWrap, actions);

  const stage = node('div', undefined, 'pa-preview-stage');
  if (paIsProjectEffect(entry)) {
    stage.append(paBuildFallbackCard(entry, '打开项目粒子，预览这个特效。'));
  } else if (entry.kind === 'image' && entry.previewable) {
    paBuildImagePreview(entry, stage);
  } else if (entry.kind === 'code') {
    void paBuildTextPreview(entry, stage);
  } else if (entry.kind === 'model' && entry.ext === '.mdl') {
    const frame = node('iframe', undefined, 'pa-model-frame');
    frame.title = '模型 3D 预览：' + entry.name;
    frame.src = '/canvas-model-preview?project=' + encodeURIComponent(selected) + '&asset=' + encodeURIComponent(entry.path);
    stage.append(frame);
  } else if (entry.kind === 'audio') {
    const wrap = node('div', undefined, 'pa-media-center');
    const card = node('div', undefined, 'pa-audio-card');
    const audio = node('audio');
    audio.controls = true;
    audio.preload = 'metadata';
    audio.src = paFileUrl(entry.path, entry.mtimeMs);
    audio.addEventListener('error', () => {
      replace(stage, [paBuildFallbackCard(entry, '浏览器无法解码此音频格式，请在本地播放器中查看。')]);
    }, { once: true });
    card.append(paKindIcon(entry, true, false), node('strong', entry.name), node('span', paFormatSize(entry.size) + ' · ' + entry.path, 'pa-preview-meta'), audio);
    wrap.append(card);
    stage.append(wrap);
  } else if (entry.kind === 'video') {
    const wrap = node('div', undefined, 'pa-media-center');
    const video = node('video', undefined, 'pa-video-el');
    video.controls = true;
    video.preload = 'metadata';
    video.src = paFileUrl(entry.path, entry.mtimeMs);
    video.addEventListener('error', () => {
      replace(stage, [paBuildFallbackCard(entry, '浏览器无法解码此视频格式，请在本地播放器中查看。')]);
    }, { once: true });
    wrap.append(video, node('span', entry.path + ' · ' + paFormatSize(entry.size), 'pa-preview-meta'));
    stage.append(wrap);
  } else {
    const reason =
      entry.kind === 'image'
        ? '此图片格式暂不支持浏览器直接预览，或超过预览体积/像素上限。'
        : entry.kind === 'model'
          ? '内置 3D 预览目前支持 UrhoX .mdl 模型；其他格式请在本地建模工具中查看。'
          : '此文件类型暂不支持在线预览。';
    stage.append(paBuildFallbackCard(entry, reason));
  }

  mainHost.append(bar, stage);
}

function paRenderDirectory(mainHost) {
  const filterBar = node('div', undefined, 'pa-filterbar');
  const search = node('input', undefined, 'pa-search');
  search.type = 'search';
  search.placeholder = '筛选当前目录文件名…';
  search.setAttribute('aria-label', '筛选当前目录文件名');
  search.value = pa.query;
  search.addEventListener('input', () => {
    pa.query = search.value;
    clearTimeout(pa.searchTimer);
    pa.searchTimer = setTimeout(() => void paLoadCurrentDir(false), 180);
  });

  const kindSel = node('select', undefined, 'pa-select');
  kindSel.setAttribute('aria-label', '按类型筛选');
  [['all','全部类型'],['folder','文件夹'],['image','图片'],['code','代码/配置'],['model','模型'],['audio','音频'],['video','视频'],['other','其他']].forEach(([val, lbl]) => {
    const opt = node('option', lbl); opt.value = val; kindSel.append(opt);
  });
  kindSel.value = pa.kind;
  kindSel.addEventListener('change', () => { pa.kind = kindSel.value; void paLoadCurrentDir(false); });

  const sortSel = node('select', undefined, 'pa-select');
  sortSel.setAttribute('aria-label', '排序方式');
  [['name','按名称'],['size','按大小'],['mtime','按修改时间'],['type','按类型']].forEach(([val, lbl]) => {
    const opt = node('option', lbl); opt.value = val; sortSel.append(opt);
  });
  sortSel.value = pa.sort;
  sortSel.addEventListener('change', () => { pa.sort = sortSel.value; void paLoadCurrentDir(false); });

  const orderBtn = button(pa.order === 'asc' ? '升序' : '降序', () => {
    pa.order = pa.order === 'asc' ? 'desc' : 'asc';
    void paLoadCurrentDir(false);
  });
  orderBtn.style.minHeight = '30px';
  orderBtn.style.padding = '2px 9px';
  orderBtn.style.fontSize = '12px';

  const seg = node('div', undefined, 'pa-segment');
  seg.append(
    button('网格', () => { pa.viewMode = 'grid'; paRenderMain(); }, { className: pa.viewMode === 'grid' ? 'is-active' : undefined }),
    button('列表', () => { pa.viewMode = 'list'; paRenderMain(); }, { className: pa.viewMode === 'list' ? 'is-active' : undefined })
  );

  filterBar.append(search, kindSel, sortSel, orderBtn, seg);
  if (pa.viewMode === 'grid') {
    const scale = node('input', undefined, 'pa-scale');
    scale.type = 'range';
    scale.min = '136';
    scale.max = '256';
    scale.value = String(pa.cardMin);
    scale.title = '调整卡片大小';
    scale.setAttribute('aria-label', '调整卡片大小');
    scale.addEventListener('input', () => {
      pa.cardMin = Number(scale.value);
      const content = $('pa-content');
      if (content) content.style.setProperty('--pa-card-min', pa.cardMin + 'px');
    });
    filterBar.append(scale);
  }
  const countHints = [];
  if (pa.dirTruncated) countHints.push('目录超大已截断');
  if (pa.dirSortFallback) countHints.push('已回退按名称排序');
  const countText = pa.dirLoading && !pa.dirItems.length
    ? '读取中…'
    : '共 ' + pa.dirTotal + ' 项' +
      (pa.dirItems.length < pa.dirTotal ? '（已加载 ' + pa.dirItems.length + '）' : '') +
      (countHints.length ? ' · ' + countHints.join(' · ') : '');
  filterBar.append(node('span', countText, 'pa-count-meta'));
  mainHost.append(filterBar);

  if (pa.dirReadOnly) {
    const roBanner = node('div', undefined, 'pa-ro-banner');
    roBanner.append(
      node('span', '只读', 'pa-ro-badge'),
      node('span', '当前目录来自 AI Dev Kit 或远端 Git 忽略目录，仅支持浏览，不可复制、修改或新增文件/文件夹。')
    );
    mainHost.append(roBanner);
  }

  const content = node('div', undefined, 'pa-content');
  content.id = 'pa-content';
  content.dataset.dir = pa.dir;
  content.style.setProperty('--pa-card-min', pa.cardMin + 'px');
  content.addEventListener('contextmenu', e => {
    if (e.target === content || e.target.classList.contains('pa-grid') || e.target.classList.contains('pa-empty')) {
      e.preventDefault();
      paShowContextMenu(e.clientX, e.clientY, null, pa.dir);
    }
  });
  mainHost.append(content);

  if (pa.dirError) {
    const empty = node('div', undefined, 'pa-empty');
    empty.append(node('strong', '目录读取失败'), node('span', pa.dirError), button('重试', () => void paLoadCurrentDir(false)));
    content.append(empty);
    return;
  }
  if (pa.dirLoading && !pa.dirItems.length) {
    content.append(node('div', '正在读取目录…', 'pa-empty'));
    return;
  }
  if (!pa.dirItems.length) {
    const empty = node('div', undefined, 'pa-empty');
    if (pa.query || pa.kind !== 'all') {
      empty.append(
        node('strong', '当前筛选条件下没有匹配项'),
        button('清空筛选', () => { pa.query = ''; pa.kind = 'all'; void paLoadCurrentDir(false); })
      );
    } else {
      empty.append(node('strong', '此文件夹为空'));
      if (!pa.dirReadOnly) empty.append(button('新建文件夹', () => paOpenMkdirDialog(pa.dir)));
    }
    content.append(empty);
    return;
  }

  const observer = paEnsureThumbObserver();
  const handleItemClick = (entry, event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || pa.selecting) {
      paToggleSelection(entry, event);
      return;
    }
    if (entry.isDir) paOpenDir(entry.path);
    else paOpenFile(entry);
  };

  if (pa.viewMode === 'grid') {
    const grid = node('div', undefined, 'pa-grid');
    pa.dirItems.forEach(entry => {
      const isSel = pa.selectedPaths.has(entry.path);
      const card = node('div', undefined, 'pa-card' + (isSel ? ' is-selected' : '') + (entry.readonly ? ' is-readonly' : ''));
      card.title = entry.path;

      const check = node('input', undefined, 'pa-card-check');
      check.type = 'checkbox';
      check.checked = isSel;
      check.setAttribute('aria-label', '选择 ' + entry.name);
      check.addEventListener('click', e => { e.stopPropagation(); paToggleSelection(entry, e); });

      const thumb = node('div', undefined, 'pa-card-thumb' + (entry.kind === 'image' && entry.previewable ? ' is-checker' : ''));
      if (entry.kind === 'image' && entry.previewable) {
        const placeholder = node('span', '加载中…', 'pa-thumb-loading');
        const img = node('img');
        img.alt = entry.name;
        img.decoding = 'async';
        img.dataset.src = paFileUrl(entry.path, entry.mtimeMs);
        img.addEventListener('load', () => placeholder.remove(), { once: true });
        img.addEventListener('error', () => {
          img.remove();
          placeholder.textContent = '预览不可用';
        }, { once: true });
        thumb.append(placeholder, img);
        if (observer) observer.observe(img);
        else img.src = img.dataset.src;
      } else {
        thumb.append(paKindIcon(entry, true, false));
      }
      if (entry.readonly) {
        thumb.append(node('span', '只读', 'pa-card-ro'));
      }
      if (!entry.isDir && entry.ext) {
        thumb.append(node('span', entry.ext.slice(1).toUpperCase(), 'pa-card-badge'));
      }

      const body = node('div', undefined, 'pa-card-body');
      body.append(node('div', entry.name, 'pa-card-name'));
      const meta = entry.isDir
        ? (entry.hasChildren ? '文件夹' : '空文件夹')
        : (entry.width && entry.height ? entry.width + '×' + entry.height + ' · ' : '') + paFormatSize(entry.size) + (entry.hasMeta ? ' · meta' : '');
      body.append(node('div', meta, 'pa-card-meta'));

      card.append(check, thumb, body);
      card.addEventListener('click', e => handleItemClick(entry, e));
      card.addEventListener('dblclick', () => (entry.isDir ? paOpenDir(entry.path) : paOpenFile(entry)));
      card.addEventListener('contextmenu', e => {
        e.preventDefault();
        paShowContextMenu(e.clientX, e.clientY, entry, pa.dir);
      });
      grid.append(card);
    });
    content.append(grid);
  } else {
    const list = node('div', undefined, 'pa-list');
    const head = node('div', undefined, 'pa-list-head');
    head.append(node('span', ''), node('span', ''), node('span', '名称'), node('span', '类型'), node('span', '大小'), node('span', '修改时间'));
    list.append(head);
    pa.dirItems.forEach(entry => {
      const isSel = pa.selectedPaths.has(entry.path);
      const row = node('div', undefined, 'pa-list-row' + (isSel ? ' is-selected' : '') + (entry.readonly ? ' is-readonly' : ''));
      row.title = entry.path;

      const check = node('input', undefined, 'pa-list-check');
      check.type = 'checkbox';
      check.checked = isSel;
      check.setAttribute('aria-label', '选择 ' + entry.name);
      check.addEventListener('click', e => { e.stopPropagation(); paToggleSelection(entry, e); });

      const thumb = node('div', undefined, 'pa-list-thumb');
      if (entry.kind === 'image' && entry.previewable) {
        const img = node('img');
        img.alt = entry.name;
        img.decoding = 'async';
        img.dataset.src = paFileUrl(entry.path, entry.mtimeMs);
        img.addEventListener('error', () => { replace(thumb, [paKindIcon(entry, false, false)]); }, { once: true });
        thumb.append(img);
        if (observer) observer.observe(img);
        else img.src = img.dataset.src;
      } else {
        thumb.append(paKindIcon(entry, false, false));
      }

      const nameCell = node('div', undefined, 'pa-list-name');
      nameCell.append(node('span', entry.name));
      if (entry.readonly) nameCell.append(node('span', '只读', 'pa-ro-badge'));
      if (entry.hasMeta) nameCell.append(node('span', 'meta', 'pa-meta-pill'));

      const typeLabel = paKindLabel(entry);
      const sizeLabel = entry.isDir ? '—' : paFormatSize(entry.size);
      row.append(
        check,
        thumb,
        nameCell,
        node('span', typeLabel, 'pa-list-cell'),
        node('span', sizeLabel, 'pa-list-cell'),
        node('span', paFormatTime(entry.mtimeMs), 'pa-list-cell')
      );
      row.addEventListener('click', e => handleItemClick(entry, e));
      row.addEventListener('dblclick', () => (entry.isDir ? paOpenDir(entry.path) : paOpenFile(entry)));
      row.addEventListener('contextmenu', e => {
        e.preventDefault();
        paShowContextMenu(e.clientX, e.clientY, entry, pa.dir);
      });
      list.append(row);
    });
    content.append(list);
  }

  if (pa.dirHasMore) {
    const moreWrap = node('div', undefined, 'pa-more-wrap');
    const moreBtn = button(
      pa.dirLoading ? '加载中…' : '加载更多（已显示 ' + pa.dirItems.length + ' / ' + pa.dirTotal + '）',
      () => void paLoadCurrentDir(true)
    );
    moreBtn.disabled = pa.dirLoading;
    moreWrap.append(moreBtn);
    content.append(moreWrap);
  }

  if (pa.selectedPaths.size > 0) {
    const selectedEntries = pa.dirItems.filter(it => pa.selectedPaths.has(it.path));
    const hasReadOnly = selectedEntries.some(it => it.readonly || it.path === '.project' || it.path === '.git');
    const totalBytes = selectedEntries.reduce((sum, item) => sum + (item.isDir ? 0 : item.size), 0);
    const bar = node('div', undefined, 'pa-batch-bar');
    bar.append(
      node(
        'span',
        '已选 ' + selectedEntries.length + ' 项' + (totalBytes ? ' · ' + paFormatSize(totalBytes) : '') + (hasReadOnly ? '（含只读项）' : ''),
        'pa-batch-info'
      )
    );
    const actions = node('div', undefined, 'pa-batch-actions');
    const allSelected = selectedEntries.length === pa.dirItems.length && pa.dirItems.length > 0;
    const roTip = hasReadOnly ? '所选包含只读项，不支持此操作' : '';
    const copyBtn = button('复制路径', () => void paCopyText(selectedEntries.map(e => e.path).join('\n'), '相对路径'), { disabled: hasReadOnly });
    const moveBtn = button('移动到…', () => paOpenMoveDialog(selectedEntries), { disabled: hasReadOnly });
    const delBtn = button('删除', () => paOpenDeleteDialog(selectedEntries), { className: 'pa-danger-btn', disabled: hasReadOnly });
    if (roTip) { copyBtn.title = roTip; moveBtn.title = roTip; delBtn.title = roTip; }
    actions.append(
      button(allSelected ? '取消全选' : '全选本页', () => {
        if (allSelected) pa.selectedPaths.clear();
        else pa.dirItems.forEach(item => pa.selectedPaths.add(item.path));
        paRenderMain();
      }),
      copyBtn,
      moveBtn,
      delBtn,
      button('退出多选', () => { pa.selectedPaths.clear(); pa.selecting = false; paRenderMain(); })
    );
    bar.append(actions);
    mainHost.append(bar);
  }
}

function paRenderMain() {
  const shell = $('pa-shell');
  const mainHost = $('pa-main');
  if (!shell || !mainHost) return;
  const activeEl = document.activeElement;
  const wasSearchFocused = Boolean(
    activeEl && activeEl.classList && activeEl.classList.contains('pa-search') && mainHost.contains(activeEl)
  );
  const searchSelStart = wasSearchFocused ? activeEl.selectionStart : null;
  const searchSelEnd = wasSearchFocused ? activeEl.selectionEnd : null;
  const prevScrollHost = $('pa-content');
  const prevScrollTop = prevScrollHost && prevScrollHost.dataset.dir === pa.dir ? prevScrollHost.scrollTop : null;
  shell.classList.toggle('is-selecting', pa.selecting || pa.selectedPaths.size > 0);
  shell.classList.toggle('is-tree-hidden', pa.treeHidden);
  const treeMkdir = $('pa-tree-mkdir');
  if (treeMkdir) {
    treeMkdir.disabled = pa.dirReadOnly;
    treeMkdir.title = pa.dirReadOnly ? '当前为只读目录，不允许新建文件夹' : '新建文件夹';
  }
  mainHost.replaceChildren();

  const topbar = node('div', undefined, 'pa-topbar');
  const toggleTreeBtn = button('', () => {
    pa.treeHidden = !pa.treeHidden;
    shell.classList.toggle('is-tree-hidden', pa.treeHidden);
  }, { icon: 'panelLeft', iconOnly: true, className: 'pa-icon-btn' });
  toggleTreeBtn.title = pa.treeHidden ? '显示目录树' : '隐藏目录树';
  toggleTreeBtn.setAttribute('aria-label', toggleTreeBtn.title);

  const crumbWrap = node('div', undefined, 'pa-crumb-wrap');
  paRenderBreadcrumb(crumbWrap);

  const topActions = node('div', undefined, 'pa-top-actions');
  const showAllLabel = node('label', undefined, 'pa-top-check' + (pa.showAll ? ' is-active' : ''));
  showAllLabel.title = '开启后显示 AI Dev Kit 及远端忽略的只读文件与目录';
  const showAllCheck = node('input');
  showAllCheck.type = 'checkbox';
  showAllCheck.checked = pa.showAll;
  showAllCheck.setAttribute('aria-label', '显示全部（含只读文件）');
  showAllCheck.addEventListener('change', () => {
    pa.showAll = showAllCheck.checked;
    if (!pa.showAll) {
      if (pa.previewFile && pa.previewFile.readonly) {
        paStopActiveMedia();
        pa.previewFile = null;
      }
      if (pa.dirReadOnly) {
        pa.dir = '';
        pa.dirReadOnly = false;
        pa.selectedPaths.clear();
        pa.selecting = false;
      } else {
        pa.dirItems.forEach(it => {
          if (it.readonly) pa.selectedPaths.delete(it.path);
        });
      }
    }
    paReloadExpandedTree();
    void paLoadCurrentDir(false);
    if (pa.previewFile) paRenderMain();
  });
  showAllLabel.append(showAllCheck, node('span', '显示全部'));
  topActions.append(showAllLabel);
  if (!pa.previewFile) {
    const mkdirBtn = button('新建文件夹', () => paOpenMkdirDialog(pa.dir), { disabled: pa.dirReadOnly });
    if (pa.dirReadOnly) mkdirBtn.title = '当前为只读目录，不允许新建文件夹';
    topActions.append(
      mkdirBtn,
      button(pa.selecting ? '完成多选' : '多选', () => {
        pa.selecting = !pa.selecting;
        if (!pa.selecting) pa.selectedPaths.clear();
        paRenderMain();
      }, { className: pa.selecting ? 'is-active' : undefined }),
      button(pa.showMeta ? '隐藏 .meta' : '显示 .meta', () => {
        pa.showMeta = !pa.showMeta;
        paReloadExpandedTree();
        void paLoadCurrentDir(false);
      }, { className: pa.showMeta ? 'is-active' : undefined }),
      button(pa.showHidden ? '隐藏点文件' : '显示隐藏项', () => {
        pa.showHidden = !pa.showHidden;
        paReloadExpandedTree();
        void paLoadCurrentDir(false);
      }, { className: pa.showHidden ? 'is-active' : undefined }),
      button('在文件管理器中显示', () => void paReveal(pa.dir)),
      button('刷新', () => paRefreshDirs([pa.dir]), { icon: 'refresh', iconOnly: true, className: 'pa-icon-btn' })
    );
  }
  topbar.append(toggleTreeBtn, crumbWrap, topActions);
  mainHost.append(topbar);

  if (pa.previewFile) {
    paRenderPreview(mainHost);
  } else {
    paRenderDirectory(mainHost);
    const nextScrollHost = $('pa-content');
    if (nextScrollHost) {
      const targetScroll = prevScrollTop !== null ? prevScrollTop : (pa.scrollByDir.get(pa.dir) || 0);
      if (targetScroll > 0) nextScrollHost.scrollTop = targetScroll;
    }
    if (wasSearchFocused) {
      const nextSearch = mainHost.querySelector('.pa-search');
      if (nextSearch) {
        nextSearch.focus({ preventScroll: true });
        if (searchSelStart !== null && searchSelEnd !== null) {
          try { nextSearch.setSelectionRange(searchSelStart, searchSelEnd); } catch (_) {}
        }
      }
    }
  }
}

function paBindGlobalEvents() {
  if (pa.keydownBound) return;
  pa.keydownBound = true;
  document.addEventListener('click', e => {
    if (pa.menuEl && !pa.menuEl.hidden && !pa.menuEl.contains(e.target)) paCloseMenu();
  });
  window.addEventListener('resize', paCloseMenu);
  document.addEventListener('keydown', e => {
    if (page !== 'project-assets') return;
    if (document.querySelector('dialog[open]')) return;
    const tag = (e.target && e.target.tagName) || '';
    if (['INPUT','TEXTAREA','SELECT'].includes(tag)) return;
    if (e.key === 'Escape') {
      if (pa.menuEl && !pa.menuEl.hidden) { paCloseMenu(); return; }
      if (pa.previewFile) {
        paStopActiveMedia();
        pa.previewFile = null;
        paRenderTree();
        paRenderMain();
      } else if (pa.selecting || pa.selectedPaths.size) {
        pa.selecting = false;
        pa.selectedPaths.clear();
        paRenderMain();
      }
      return;
    }
    if (e.key === 'F2') {
      const target = pa.previewFile || (pa.selectedPaths.size === 1 ? pa.dirItems.find(it => pa.selectedPaths.has(it.path)) : null);
      if (target && !target.readonly && target.path !== '.project' && target.path !== '.git') {
        e.preventDefault();
        paOpenRenameDialog(target);
      }
      return;
    }
    if (pa.previewFile && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const files = pa.dirItems.filter(i => !i.isDir);
      const idx = files.findIndex(f => f.path === pa.previewFile.path);
      if (idx !== -1) {
        const next = files[idx + (e.key === 'ArrowLeft' ? -1 : 1)];
        if (next) { e.preventDefault(); paOpenFile(next); }
      }
    }
  });
}

function renderProjectAssets() {
  paBindGlobalEvents();
  if (!currentProject()?.valid) {
    replace($('view'), [node('p', '请先在左侧选择一个有效的本地项目。', 'empty')]);
    return;
  }
  const projectChanged = pa.projectKey !== selected;
  if (projectChanged) {
    resetProjectAssetsState();
    pa.projectKey = selected;
  }

  const shell = node('section', undefined, 'pa-shell' + (pa.treeHidden ? ' is-tree-hidden' : ''));
  shell.id = 'pa-shell';
  shell.setAttribute('aria-label', '项目文件');

  const treePane = node('aside', undefined, 'pa-tree-pane');
  treePane.style.width = pa.treeWidth + 'px';
  const treeHead = node('div', undefined, 'pa-tree-head');
  treeHead.append(node('span', '项目文件', 'pa-tree-title'));
  const treeTools = node('div', undefined, 'pa-tree-tools');
  const foldBtn = button('', () => {
    pa.expanded = new Set(['']);
    paRenderTree();
  }, { className: 'pa-icon-btn' });
  foldBtn.title = '折叠全部目录';
  foldBtn.setAttribute('aria-label', '折叠全部目录');
  foldBtn.append(paSvg([['path', { d: 'm7 15 5 5 5-5' }], ['path', { d: 'm7 9 5-5 5 5' }]], 'pa-icon'));
  const newDirBtn = button('', () => paOpenMkdirDialog(pa.dir), { className: 'pa-icon-btn' });
  newDirBtn.id = 'pa-tree-mkdir';
  newDirBtn.title = '新建文件夹';
  newDirBtn.setAttribute('aria-label', '新建文件夹');
  newDirBtn.append(paSvg([
    ['path', { d: 'M12 10v6' }],
    ['path', { d: 'M9 13h6' }],
    ['path', { d: 'M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z' }],
  ], 'pa-icon'));
  const refreshTreeBtn = button('', () => {
    pa.treeCache.clear();
    pa.expanded.forEach(d => void paLoadTreeDir(d, false));
    void paLoadCurrentDir(false);
  }, { icon: 'refresh', iconOnly: true, className: 'pa-icon-btn' });
  refreshTreeBtn.title = '刷新目录树';
  treeTools.append(newDirBtn, foldBtn, refreshTreeBtn);
  treeHead.append(treeTools);

  const treeScroll = node('div', undefined, 'pa-tree-scroll');
  treeScroll.id = 'pa-tree-scroll';
  treePane.append(treeHead, treeScroll);

  const resizer = node('div', undefined, 'pa-resizer');
  resizer.setAttribute('role', 'separator');
  resizer.setAttribute('aria-orientation', 'vertical');
  resizer.addEventListener('pointerdown', e => {
    e.preventDefault();
    resizer.classList.add('is-dragging');
    resizer.setPointerCapture(e.pointerId);
  });
  resizer.addEventListener('pointermove', e => {
    if (!resizer.hasPointerCapture(e.pointerId)) return;
    const left = shell.getBoundingClientRect().left;
    pa.treeWidth = Math.max(184, Math.min(420, Math.round(e.clientX - left)));
    treePane.style.width = pa.treeWidth + 'px';
  });
  const endResize = () => resizer.classList.remove('is-dragging');
  resizer.addEventListener('pointerup', endResize);
  resizer.addEventListener('pointercancel', endResize);

  const mainHost = node('div', undefined, 'pa-main');
  mainHost.id = 'pa-main';

  shell.append(treePane, resizer, mainHost);
  replace($('view'), [shell]);

  paRenderTree();
  paRenderMain();
  if (!pa.treeCache.has('')) void paLoadTreeDir('', false);
  if (projectChanged || (!pa.dirItems.length && !pa.dirLoading)) void paLoadCurrentDir(false);
}
`;
