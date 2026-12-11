import { runHd2dDemo } from './hd2dDemo.js';

/**
 * Self-contained Maker Console page for HD-2D 6-Layer Depth, Layered Fog & Real-Time Lighting.
 * Mirrors the native UrhoX recipe (Models/Plane.mdl at real Z depths + Zone fog + native lights).
 */
export function getPixelSceneHtml(): string {
  const openTplScript =
    'document.querySelectorAll("[data-open-template]").forEach((btn)=>{btn.addEventListener("click",()=>{const c=btn.dataset.category||"角色与动画",q=btn.dataset.openTemplate||"6 层景深";if(window.parent&&window.parent!==window){window.parent.postMessage({type:"maker:open-canvas-template",category:c,q},location.origin);return;}location.href="/?"+new URLSearchParams({page:"canvas",category:c,template_q:q}).toString();});});\n';
  const script =
    'const __name = (fn) => fn;\n' + openTplScript + '(' + runHd2dDemo.toString() + ')();';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>横版 2.5D 景深、分层雾与光影</title><style>
*{box-sizing:border-box}body{margin:0;background:#111822;color:#eef3fa;font:14px/1.5 system-ui,"PingFang SC",sans-serif}main{max-width:1190px;margin:auto;padding:16px clamp(10px,3vw,30px) 28px}header,.bar,.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}header{justify-content:space-between;margin-bottom:12px}h1,h2,p{margin:0}h1{font:700 clamp(20px,2.8vw,28px)/1.2 Georgia,"Songti SC",serif;letter-spacing:.03em}h2{font-size:15px}.sub,small{color:#9fb0c6;font-size:12px}nav{display:flex;gap:6px}button{font:inherit;cursor:pointer;color:inherit;border:1px solid #3c4d63;background:#1b2636;border-radius:6px;padding:6px 12px;font-size:13px}button:hover{border-color:#f0bc88}button[aria-pressed=true]{background:#f0bc88;border-color:#f0bc88;color:#18202c;font-weight:600}.cta-bar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 12px;padding:10px 14px;border-radius:8px;background:linear-gradient(90deg,#162436,#1b2e3d);border:1px solid #35546d}.cta-bar strong{color:#ffd29d;font-size:13.5px}.cta-bar span{color:#c0cfe0;font-size:12.5px}.cta-primary{background:#18a999;border-color:#18a999;color:#0b1a1c;font-weight:600}.cta-primary:hover{background:#24bda9;border-color:#24bda9}.grid{display:grid;grid-template-columns:minmax(0,1.85fr) minmax(250px,1fr);gap:14px;align-items:start}.card{background:#182230;border:1px solid #2e3e54;border-radius:9px;padding:12px}.stage{border:1px solid #354760;border-radius:8px;overflow:hidden;background:#0a0f18}.stage canvas{width:100%;height:auto;display:block;image-rendering:pixelated}.toggles{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 6px}.sliders label{display:flex;gap:8px;align-items:center;margin:8px 0;font-size:13px;color:#cdd8e8}.sliders input{flex:1;min-width:0;accent-color:#f0bc88}.recipe{margin-top:12px;padding:10px 12px;border-radius:6px;background:#111926;border:1px solid #2a3a4f;font-size:12px;color:#c0cfe0}.recipe b{color:#ffd29d}.recipe ul{margin:6px 0 0 16px;padding:0}.recipe li{margin-bottom:4px}.warn{margin-top:8px;padding:8px 10px;border-radius:6px;background:#231820;border:1px solid #593542;font-size:12px;color:#f3c6cc}code{font-family:ui-monospace,Menlo,monospace;font-size:11px;background:rgba(255,255,255,.08);padding:1px 4px;border-radius:3px}.lrow{display:flex;gap:8px;align-items:flex-start;padding:7px 8px;border:1px solid #2a384d;border-radius:6px;margin-bottom:6px;background:#141d2a;cursor:pointer}.lrow.active{border-color:#f0bc88;background:#1f2b3d}.lrow.off{opacity:.52}.lrow b{display:block;font-size:12px;color:#f0f4fa}.lrow small{display:block;line-height:1.35;margin-top:2px}.lrow input{margin-top:3px;accent-color:#f0bc88}body [hidden]{display:none!important}@media(max-width:780px){.grid{grid-template-columns:1fr}}
</style></head><body><main>
<header>
  <div><h1>横版 2.5D 景深与光影</h1><div class="sub">开箱即用的 UrhoX 原生方案 · 6 层丝滑透视视差 + 分层雾 + 实时光影 + 部件分离堆叠车</div></div>
  <nav aria-label="演示模式">
    <button data-tab="live" aria-pressed="true">实时效果展示</button>
    <button data-tab="explode" aria-pressed="false">6 层景深拆解</button>
  </nav>
</header>
<div class="cta-bar">
  <div><strong>想换自己的场景主题并产出 6 层透明视差资产？</strong><br><span>前往自由画布套用官方模板「横版 2.5D · 6 层景深、分层雾与光影」，配合 <code>maker-hd2d-scene-workflow</code> 一键打包。</span></div>
  <button type="button" class="cta-primary" data-category="角色与动画" data-open-template="6 层景深">去画布使用官方模板</button>
</div>

<section id="pane-live">
  <div class="grid">
    <div class="card">
      <div class="stage"><canvas id="hd2d-stage" width="720" height="360" tabindex="0" aria-label="6 层景深与光影实时舞台"></canvas></div>
      <div class="toggles" role="group" aria-label="效果开关">
        <button id="tg-parallax" aria-pressed="true">6 层视差</button>
        <button id="tg-fog" aria-pressed="true">分层雾 (Zone)</button>
        <button id="tg-lamps" aria-pressed="true">路灯与投影</button>
        <button id="tg-head" aria-pressed="true">车头聚光灯</button>
        <button id="tg-emis" aria-pressed="true">自发光窗光</button>
        <button id="tg-fore" aria-pressed="true">前景遮挡</button>
        <button id="tg-pause" aria-pressed="false">暂停</button>
      </div>
      <small>A/D 或 ←→ 手动驾驶推镜头 · 空格暂停 · 关闭「6 层视差」或「分层雾」可立刻对比景深差异</small>
    </div>
    <aside class="card">
      <h2>实时参数调节</h2>
      <div class="sliders">
        <label>分层雾浓度<input id="sl-fog" type="range" min="0" max="1" value="0.78" step="0.02"></label>
        <label>环境光亮度<input id="sl-amb" type="range" min="0.05" max="1" value="0.32" step="0.02"></label>
        <label>车体切片展开<input id="sl-car-exp" type="range" min="0" max="1" value="0" step="0.02"></label>
      </div>
      <div class="recipe">
        <b>UrhoX 原生 4 步落地（零复杂框架）</b>
        <ul>
          <li><b>6 层真实 Z 摆片</b>：像素图设 <code>FILTER_NEAREST</code> 挂到 <code>Models/Plane.mdl</code>，按 Z=-5/0/9.5/22/38/46 排开。</li>
          <li><b>透视相机平滑移动</b>：直接移动原生 <code>Camera</code>，天然 60fps 丝滑视差 + Z 遮挡，无需手写像素对齐算法。</li>
          <li><b>原生 Zone 分层雾</b>：设 <code>fogStart=20 / fogEnd=82</code>，远景自动融入夜雾，近景清晰锐利。</li>
          <li><b>内置灯光与透明材质</b>：挂 <code>LIGHT_POINT / LIGHT_SPOT</code> + <code>DiffAlpha / DiffEmissiveAlpha</code>。</li>
        </ul>
      </div>
      <div class="warn"><b>Metal 1.40.1 避坑：</b>透明 2D 贴图优先用内置 <code>DiffAlpha / DiffEmissiveAlpha</code> 并关闭 <code>FXAA2 / BloomHDR</code>，避免 <code>hdrRendering=true</code> 触发管线报错黑屏。</div>
    </aside>
  </div>
</section>

<section id="pane-explode" hidden>
  <div class="grid">
    <div class="card">
      <div class="stage"><canvas id="hd2d-explode" width="720" height="360" aria-label="6 层景深立体拆解视图"></canvas></div>
      <div class="sliders"><label>图层 Z 轴展开距离<input id="sl-spread" type="range" min="0" max="1" value="0.82" step="0.02"></label></div>
      <small>悬停右侧任意图层可高亮单层；勾选/取消可独立验证每层对画面景深的贡献。</small>
    </div>
    <aside class="card">
      <h2>6 层深度栈清单（远 → 近）</h2>
      <div id="layer-list" style="margin-top:8px"></div>
    </aside>
  </div>
</section>
</main><script>${script}</script></body></html>`;
}
