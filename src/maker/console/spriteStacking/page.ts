import type { ServerResponse } from 'node:http';
import { demoResourceInfo, readDemoResource } from '../../demoResources.js';
import coupe from './coupe.json';
import { createCarFactory } from './car.js';
import { makeStudio } from './studio.js';
import { makeSideStack } from './sideStack.js';
import { makeFleet, type VehicleSpec } from './fleet.js';

export async function serveSpriteStackingResource(response: ServerResponse): Promise<void> {
  const info = demoResourceInfo(coupe.resourceId);
  const bytes = await readDemoResource(coupe.resourceId);
  response.writeHead(200, { 'Content-Type': info.type, 'Cache-Control': 'public, max-age=3600' });
  response.end(bytes);
}

async function runDemo(
  sheetUrl: string,
  factory: ReturnType<typeof createCarFactory>,
  studioFactory: typeof makeStudio,
  sideFactory: typeof makeSideStack,
  fleet: ReturnType<typeof makeFleet>
) {
  const id = <T extends HTMLElement>(name: string) => document.getElementById(name) as T;
  const openCanvasTemplate = (category: string, q: string) => {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        { type: 'maker:open-canvas-template', category, q },
        location.origin
      );
      return;
    }
    const query = new URLSearchParams({ page: 'canvas', category, template_q: q });
    location.href = '/?' + query.toString();
  };
  document.querySelectorAll<HTMLButtonElement>('[data-open-template]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openCanvasTemplate(btn.dataset.category || '3D 模型', btn.dataset.openTemplate || '精灵堆叠');
    });
  });

  const loader = id('cdn-loading');
  const loadText = id('cdn-loading-text');
  const retryBtn = id<HTMLButtonElement>('cdn-retry');
  let original: HTMLImageElement | null = null;
  async function loadCoupeSheet(): Promise<HTMLImageElement | null> {
    loader.hidden = false;
    loader.classList.remove('is-error');
    retryBtn.hidden = true;
    loadText.textContent = '正在加载示例四视图素材…';
    try {
      const im = new Image();
      im.src = sheetUrl + (sheetUrl.includes('?') ? '&' : '?') + 't=' + Date.now();
      await im.decode();
      loader.hidden = true;
      return im;
    } catch {
      loader.classList.add('is-error');
      loadText.textContent = '小跑车示例图加载失败，可点重试或先切换其它 4 款内置模型。';
      retryBtn.hidden = false;
      return null;
    }
  }
  original = await loadCoupeSheet();
  const specs = fleet.specs;
  function assetFor(target: VehicleSpec) {
    if (target.id !== 'coupe' || !original) return fleet.build(target.id);
    const canvas = factory.surface(
      target.w * 3 + target.length + 12,
      Math.max(target.length, target.height)
    );
    canvas.getContext('2d')!.drawImage(original, 0, 0);
    return factory.cut(canvas, target);
  }
  const initialSpec =
    (original ? specs.find((s) => s.id === 'coupe') : specs.find((s) => s.id === 'police')) ??
    specs[0];
  const initialAsset = assetFor(initialSpec);
  const studio = studioFactory(id<HTMLCanvasElement>('studio'), initialAsset),
    side = sideFactory(id<HTMLCanvasElement>('side-canvas'), initialAsset, initialSpec);
  let asset = initialAsset,
    spec = initialSpec;
  const source = id<HTMLCanvasElement>('sheet');
  const sourceCtx = source.getContext('2d')!;
  function showViews() {
    source.width = asset.sheet.width;
    source.height = asset.sheet.height;
    sourceCtx.clearRect(0, 0, source.width, source.height);
    sourceCtx.drawImage(asset.sheet, 0, 0);
  }
  const fleetBar = id('fleet');
  const buttons = specs.map((s) => {
    const b = document.createElement('button');
    b.textContent = s.label;
    b.dataset.vehicle = s.id;
    b.disabled = s.id === 'coupe' && !original;
    b.onclick = () => useVehicle(s);
    fleetBar.append(b);
    return b;
  });
  function useVehicle(next: VehicleSpec) {
    if (next.id === 'coupe' && !original) return;
    if (next.id !== spec.id) {
      asset = assetFor(next);
      spec = next;
      studio.refresh(asset);
      side.refresh(asset, next);
      showViews();
    }
    id('fleet-note').textContent = next.note;
    id('stack-note').textContent =
      '每层 ' +
      spec.w +
      ' × ' +
      spec.length +
      ' px，共 ' +
      asset.layers.length +
      ' 层，透明处露出下层。';
    id('save-sheet').textContent = '下载四视图';
    id('save-atlas').textContent = '下载切片 PNG';
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.vehicle === next.id));
  }
  showViews();
  let view = 'studio',
    visible = true,
    prev = 0,
    raf = 0;
  function frame(t: number) {
    raf = 0;
    if (!visible || document.hidden) return;
    const dt = prev ? Math.min(0.05, (t - prev) / 1000) : 0;
    prev = t;
    if (view === 'side') side.draw(dt);
    else studio.draw(dt);
    raf = requestAnimationFrame(frame);
  }
  const hd2dFrame = id<HTMLIFrameElement>('hd2d-frame');
  function syncHd2dVisibility() {
    hd2dFrame.contentWindow?.postMessage(
      {
        type: 'maker:sprite-stacking-visibility',
        visible: visible && !document.hidden && view === 'hd2d',
      },
      location.origin
    );
  }
  function resume() {
    cancelAnimationFrame(raf);
    prev = 0;
    const active = visible && !document.hidden;
    side.enable(active && view === 'side');
    syncHd2dVisibility();
    if (active && view !== 'hd2d') raf = requestAnimationFrame(frame);
  }
  function select(v: string) {
    view = v;
    id('studio-pane').hidden = v !== 'studio';
    id('side-pane').hidden = v !== 'side';
    id('hd2d-pane').hidden = v !== 'hd2d';
    id('fleet-bar').hidden = v === 'hd2d';
    id('stack-cta').hidden = v === 'hd2d';
    if (v === 'hd2d' && !hd2dFrame.getAttribute('src')) {
      hd2dFrame.onload = syncHd2dVisibility;
      hd2dFrame.src = '/pixel-scene';
    }
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-view]')))
      b.setAttribute('aria-pressed', String(b.dataset.view === v));
    resume();
    if (v === 'side') id<HTMLCanvasElement>('side-canvas').focus({ preventScroll: true });
  }
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-view]')))
    b.onclick = () => select(b.dataset.view!);
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    if (e.source === parent && e.data?.type === 'maker:sprite-stacking-visibility') {
      visible = e.data.visible === true;
      resume();
    } else if (
      e.source === hd2dFrame.contentWindow &&
      e.data?.type === 'maker:open-canvas-template'
    ) {
      openCanvasTemplate(
        typeof e.data.category === 'string' ? e.data.category : '角色与动画',
        typeof e.data.q === 'string' ? e.data.q : '6 层景深'
      );
    }
  });
  document.addEventListener('visibilitychange', resume);
  function download(canvas: HTMLCanvasElement, name: string) {
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = name;
    a.click();
  }
  id('save-sheet').onclick = () => download(asset.sheet, 'stack-' + spec.id + '-views.png');
  id('save-atlas').onclick = () => download(asset.atlas, 'stack-' + spec.id + '-slices.png');
  const upload = id<HTMLInputElement>('upload');
  upload.onchange = async () => {
    const file = upload.files?.[0];
    if (!file) return;
    upload.disabled = true;
    const msg = id('file-status');
    msg.textContent = '正在切片…';
    const url = URL.createObjectURL(file);
    try {
      if (file.size > 1024 * 1024) throw Error('PNG 请小于 1 MiB。');
      const sheetW = spec.w * 3 + spec.length + 12,
        sheetH = Math.max(spec.length, spec.height);
      const signature = new Uint8Array(await file.slice(0, 24).arrayBuffer());
      const header = new DataView(signature.buffer);
      if (
        signature.length !== 24 ||
        header.getUint32(0) !== 0x89504e47 ||
        header.getUint32(4) !== 0x0d0a1a0a ||
        header.getUint32(16) !== sheetW ||
        header.getUint32(20) !== sheetH
      )
        throw Error('请选择 ' + sheetW + ' × ' + sheetH + ' 的四视图 PNG。');
      const im = new Image();
      im.src = url;
      await im.decode();
      const sheet = factory.surface(im.width, im.height);
      sheet.getContext('2d')!.drawImage(im, 0, 0);
      const next = factory.cut(sheet, spec);
      asset = next;
      showViews();
      studio.refresh(next);
      side.refresh(next, spec);
      msg.textContent = '已重新切出 ' + next.layers.length + ' 层，俯视与横版均已更新。';
    } catch (error) {
      msg.textContent = error instanceof Error ? error.message : '无法读取 PNG。';
    } finally {
      URL.revokeObjectURL(url);
      upload.value = '';
      upload.disabled = false;
    }
  };
  retryBtn.onclick = async () => {
    const loaded = await loadCoupeSheet();
    if (!loaded) return;
    original = loaded;
    for (const b of buttons) {
      if (b.dataset.vehicle === 'coupe') b.disabled = false;
    }
    const target = specs.find((s) => s.id === 'coupe') ?? specs[0];
    asset = assetFor(target);
    spec = target;
    studio.refresh(asset);
    side.refresh(asset, target);
    showViews();
    useVehicle(target);
  };
  useVehicle(initialSpec);
  select('studio');
}

export function getSpriteStackingHtml(): string {
  // tsx development builds wrap local function expressions in esbuild's name helper.
  // The helpers need the same scope when the browser runs this self-contained script.
  const script =
    'const __name = (fn) => fn;\n(' +
    runDemo.toString() +
    ')(' +
    JSON.stringify('/sprite-stacking/resource') +
    ',(' +
    createCarFactory.toString() +
    ')(),' +
    makeStudio.toString() +
    ',' +
    makeSideStack.toString() +
    ',(' +
    makeFleet.toString() +
    ')());';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>精灵堆叠 · 俯视与横版双视角</title><style>
*{box-sizing:border-box}body{margin:0;background:#182029;color:#fff3db;font:15px/1.5 system-ui,"PingFang SC",sans-serif}main{max-width:1190px;margin:auto;padding:16px clamp(10px,3vw,32px) 28px}header,.bar,.label{display:flex;align-items:center;gap:12px}header{justify-content:space-between;margin-bottom:12px;flex-wrap:wrap}h1,h2,p,figure{margin:0}h1{font:700 clamp(20px,3vw,30px)/1.2 Georgia,"Songti SC",serif;letter-spacing:.04em}h2{font-size:15px}.sub,small,figcaption,output{color:#c0c3b9;font-size:13px}button,.upload{font:inherit;cursor:pointer;color:inherit;border:1px solid #536065;background:#25323a;border-radius:5px;padding:6px 12px;font-size:13px}button:hover,.upload:hover{border-color:#e5b992}button:focus-visible,input:focus-visible,.upload:focus-within{outline:2px solid #ffd09f;outline-offset:2px}button:disabled{opacity:.54;cursor:default}button[aria-pressed=true]{background:#f1bc91;border-color:#f1bc91;color:#272b36}nav{display:flex;gap:5px;flex-wrap:wrap}.cta-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:18px 0 0;padding:10px 14px;border-radius:8px;background:linear-gradient(90deg,#1f3138,#233a3d);border:1px solid #3f666c}.cta-bar strong{color:#ffd6a3;font-size:13.5px}.cta-bar span{color:#cbd8da;font-size:12.5px}.cta-primary{background:#18a999;border-color:#18a999;color:#0b1a1c;font-weight:600}.cta-primary:hover{background:#24bda9;border-color:#24bda9}.cdn-banner{display:flex;align-items:center;gap:10px;margin:0 0 10px;padding:8px 12px;border-radius:6px;background:#1c2a31;border:1px solid #3a4f59;font-size:12.5px;color:#d6e0e3}.cdn-banner.is-error{background:#2d1f24;border-color:#74404d;color:#f5cad3}.spinner{width:14px;height:14px;border:2px solid rgba(255,214,163,.3);border-top-color:#ffd6a3;border-radius:50%;animation:spin .8s linear infinite}.cdn-banner.is-error .spinner{display:none}@keyframes spin{to{transform:rotate(360deg)}}.bar{padding:8px 0;flex-wrap:wrap;justify-content:space-between}.buttons{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.studio{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(240px,1fr);gap:14px}.bench,aside{background:#202d32;border:1px solid #46565b;border-radius:8px;padding:12px}.bench>canvas{width:100%;image-rendering:pixelated;background:#233538;display:block;border-radius:4px}.label{justify-content:space-between;margin-bottom:6px}.sliders label{display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13px}.sliders input{flex:1;min-width:0;accent-color:#ed987a}.views{width:100%;image-rendering:pixelated;margin:10px 0 0;background:#162327;border-radius:4px}.selected{height:90px;width:auto;image-rendering:pixelated;background:repeating-conic-gradient(#364448 0% 25%,#2e393d 0% 50%) 0 0/12px 12px}.frames{display:flex;flex-wrap:wrap;gap:3px;margin:6px 0 12px;overflow:auto}.frames button{padding:3px;flex:1;min-width:24px;background-color:#344349}.frames button[aria-pressed=true]{background-color:#ebb88d}.frames canvas{display:block;width:100%;image-rendering:pixelated}.upload{display:inline-block;position:relative;overflow:hidden}.upload input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}aside p{margin:8px 0 12px;font-size:13px;color:#d0d6d4}#file-status{min-height:18px;display:block;margin-top:6px}#fleet{padding:0}.recipe{margin-top:12px;padding:10px 12px;border-radius:6px;background:#162127;border:1px solid #35474f;font-size:12px;color:#c8d3d8}.recipe b{color:#ffd29d}.recipe ul{margin:6px 0 0 16px;padding:0}.recipe li{margin-bottom:4px}.strip-wrap{margin-top:10px;padding:8px;background:#141e24;border-radius:6px;overflow-x:auto}.strip-wrap canvas{height:56px;width:auto;image-rendering:pixelated;display:block}.hd2d-frame{display:block;width:100%;height:760px;border:0;border-radius:8px;background:#111822}body [hidden]{display:none!important}@media(max-width:740px){.studio{grid-template-columns:1fr}}
</style></head><body><main><header><div><h1>精灵堆叠</h1><div class="sub">同一套四视图素材 · 俯视 45° 分层 + 横版 2.5D 部件分离 + 6 层景深光影</div></div><nav aria-label="视角"><button data-view="studio">俯视 45° 分层拆解</button><button data-view="side">横版 2.5D（车轮分离）</button><button data-view="hd2d">6 层景深与光影</button></nav></header>
<div id="cdn-loading" class="cdn-banner" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><span id="cdn-loading-text">正在加载示例四视图素材…</span><button type="button" id="cdn-retry" hidden>重新加载</button></div>
<div id="fleet-bar" class="bar"><div class="buttons" id="fleet" role="group" aria-label="模型切换"></div><small id="fleet-note"></small></div>

<section id="studio-pane"><div class="studio"><div class="bench"><div class="label"><h2>俯视 45° · 沿高度轴（Z）逐层合拢</h2><span id="film" class="sub"></span></div><canvas id="studio" width="520" height="270" aria-label="像素模型从透明薄片合拢到 360° 旋转"></canvas><div class="sliders"><label>合成进度<input id="timeline" type="range" min="0" max="18" value="0" step=".01"></label><label>展开层距<input id="spacing" type="range" min="0" max="9" value="0" step=".1"></label><label>手动转角<input id="rotation" type="range" min="0" max="360" value="27"></label></div><div class="buttons"><button id="play">暂停</button><button id="replay">重播组装</button></div></div><aside><h2>原始四视图</h2><canvas class="views" id="sheet" width="126" height="39"></canvas><figcaption>顶视 · 侧视 · 正视 · 后视</figcaption><p id="stack-note">顶视给出占地轮廓，侧视与正后视决定每个高度保留的像素。</p><div class="buttons"><button id="save-sheet">下载四视图</button><label class="upload">换入四视图<input type="file" id="upload" accept="image/png" aria-label="换入四视图 PNG"></label></div><small id="file-status" role="status">沿用原图尺寸、排列和透明背景。</small></aside></div><div class="bar"><h2>透明切片条带（底盘 → 顶部）</h2><button id="save-atlas">下载切片 PNG</button></div><div id="frames" class="frames"></div><div class="buttons"><canvas class="selected" id="selected-layer" width="25" height="39"></canvas><span>当前切片 &nbsp; <b id="layer-number"></b><br><small>点选薄片，查看它在立体模型上的位置。</small></span></div></section>

<section id="side-pane" hidden><div class="studio"><div class="bench"><div class="label"><h2>横版 2.5D · 沿景深轴（X）切片 + 车轮/双腿分离动画</h2><small>A/D 移动 · E 展开切片</small></div><canvas id="side-canvas" width="640" height="300" tabindex="0" aria-label="横版 2.5D 景深切片与车轮分离旋转"></canvas><div class="sliders"><label>切片爆炸展开<input id="side-explode" type="range" min="0" max="1" value="0" step=".01"></label><label>横向透视位置<input id="side-pan" type="range" min="-160" max="160" value="0" step="1"></label><label>行驶速度<input id="side-speed" type="range" min="0" max="140" value="75" step="1"></label></div><div class="buttons"><button id="side-play">暂停行驶</button><button id="side-highlight" aria-pressed="false">高亮独立部件</button></div></div><aside><h2>为什么横版像真 3D？</h2><p id="side-info">同一份四视图沿景深轴重切。</p><div class="strip-wrap"><canvas id="side-strip" width="300" height="44"></canvas></div><figcaption>横版侧视景深切片（远侧 → 近侧）+ 独立轮胎切片</figcaption><div class="recipe"><b>UrhoX 原生复刻 3 步（无需建模）</b><ul><li><b>机身挂 Z 轴</b>：将 12 张 <code>FILTER_NEAREST</code> 侧视切片挂到 <code>Models/Plane.mdl</code>，沿 Z 等距排开，透视相机自然呈现前/中/后立体厚度。</li><li><b>车轮/肢体分离</b>：4 个轮胎各自 4 层切片独立成子节点，每帧 <code>rotation = Quaternion(0,0,-angle)</code> 按车速自转。</li><li><b>内置透明材质</b>：直接用 <code>Techniques/DiffAlpha.xml</code>，原生吃点光、聚光灯与 <code>Zone</code> 雾。</li></ul></div></aside></div></section>
<section id="hd2d-pane" hidden><iframe id="hd2d-frame" class="hd2d-frame" title="横版 2.5D 景深与光影"></iframe></section>
<div id="stack-cta" class="cta-bar"><div><strong>想替换成自己的车型 / 机甲并产出切片资产？</strong><br><span>前往自由画布套用精灵堆叠官方模板（俯视 45° / 横版 2.5D），换图后配合 <code>maker-sprite-stack-workflow</code> 即可出片。</span></div><button type="button" class="cta-primary" data-category="3D 模型" data-open-template="精灵堆叠">去画布使用模板</button></div>
</main><script>${script}</script></body></html>`;
}
