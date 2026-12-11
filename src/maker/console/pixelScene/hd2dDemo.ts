/**
 * Interactive HD-2D 6-Layer Depth, Layered Fog, Real-Time Lighting & Layer Exploder Demo.
 * Designed as a zero-dependency, 60fps reference matching UrhoX's native 3D-camera 2.5D pipeline
 * (Models/Plane.mdl at real Z depths + Zone depth fog + native Point/Spot lights + DiffAlpha).
 */
export function runHd2dDemo() {
  const id = <T extends HTMLElement>(name: string) => document.getElementById(name) as T;
  const stageCanvas = id<HTMLCanvasElement>('hd2d-stage');
  const explodeCanvas = id<HTMLCanvasElement>('hd2d-explode');
  const sg = stageCanvas.getContext('2d')!;
  const eg = explodeCanvas.getContext('2d')!;
  const W = stageCanvas.width,
    H = stageCanvas.height;

  interface LayerDef {
    id: string;
    code: string;
    name: string;
    z: number;
    parallax: number;
    fogWeight: number;
    urhoxApi: string;
    enabled: boolean;
    canvas: HTMLCanvasElement;
    emCanvas?: HTMLCanvasElement;
  }

  function makeCanvas(w: number, h: number) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  // ---- 1. Procedural Crisp Pixel Art Layers (same open Night Harbor Bridge as UrhoX demo) ----
  function buildSky() {
    const c = makeCanvas(280, 140);
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 140);
    grad.addColorStop(0, '#0f1830');
    grad.addColorStop(0.65, '#1d2d52');
    grad.addColorStop(1, '#314773');
    g.fillStyle = grad;
    g.fillRect(0, 0, 280, 140);
    // Moon + soft halo
    const mx = 204,
      my = 44;
    const mg = g.createRadialGradient(mx, my, 8, mx, my, 46);
    mg.addColorStop(0, 'rgba(255,248,224,0.65)');
    mg.addColorStop(0.5, 'rgba(210,224,255,0.18)');
    mg.addColorStop(1, 'rgba(210,224,255,0)');
    g.fillStyle = mg;
    g.fillRect(mx - 48, my - 48, 96, 96);
    g.fillStyle = '#fff8e0';
    for (let y = -11; y <= 11; y++)
      for (let x = -11; x <= 11; x++) if (x * x + y * y <= 118) g.fillRect(mx + x, my + y, 1, 1);
    g.fillStyle = '#d8e6ff';
    for (let i = 0; i < 48; i++) {
      const sx = (i * 67 + 13) % 280,
        sy = (i * 29 + 5) % 72;
      if (Math.hypot(sx - mx, sy - my) > 16) g.fillRect(sx, sy, 1, 1);
    }
    return c;
  }

  function buildBg3City() {
    const c = makeCanvas(384, 140);
    const em = makeCanvas(384, 140);
    const g = c.getContext('2d')!;
    const ge = em.getContext('2d')!;
    // Distant mountain ridge
    g.fillStyle = '#1b2640';
    for (let x = 0; x < 384; x++) {
      const mh = Math.round(36 + 16 * Math.sin(x * 0.022) + 10 * Math.sin(x * 0.055 + 1.1));
      g.fillRect(x, 140 - mh, 1, mh);
    }
    // Skyline towers + lit windows
    let x = 6,
      idx = 0;
    while (x < 372) {
      const bw = 14 + ((idx * 11) % 18);
      const bh = 42 + ((idx * 27) % 62);
      const top = 140 - bh;
      const sh = (idx % 3) * 6;
      g.fillStyle = `rgb(${32 + sh},${42 + sh},${66 + sh})`;
      g.fillRect(x, top, bw, bh);
      g.fillStyle = `rgb(${48 + sh},${60 + sh},${88 + sh})`;
      g.fillRect(x, top, 2, bh);
      for (let wy = top + 6; wy < 128; wy += 6) {
        for (let wx = x + 3; wx < x + bw - 3; wx += 4) {
          const h = (idx * 37 + wx * 17 + wy * 13) % 9;
          if (h === 0 || h === 2) {
            g.fillStyle = '#ffcc76';
            ge.fillStyle = '#ffcc76';
            g.fillRect(wx, wy, 2, 2);
            ge.fillRect(wx, wy, 2, 2);
          } else if (h === 5) {
            g.fillStyle = '#7ae0e6';
            ge.fillStyle = '#7ae0e6';
            g.fillRect(wx, wy, 2, 2);
            ge.fillRect(wx, wy, 2, 2);
          }
        }
      }
      if (bh > 80) {
        const ax = x + Math.floor(bw / 2);
        g.fillStyle = '#384664';
        g.fillRect(ax, top - 12, 1, 12);
        g.fillStyle = '#ff5248';
        ge.fillStyle = '#ff5248';
        g.fillRect(ax, top - 12, 2, 2);
        ge.fillRect(ax, top - 12, 2, 2);
      }
      x += bw + 4 + (idx % 6);
      idx++;
    }
    return { c, em };
  }

  function buildBg2Viaduct() {
    const c = makeCanvas(384, 140);
    const em = makeCanvas(384, 140);
    const g = c.getContext('2d')!;
    const ge = em.getContext('2d')!;
    g.fillStyle = '#2d374e';
    g.fillRect(0, 62, 384, 10);
    g.fillStyle = '#485876';
    g.fillRect(0, 60, 384, 2);
    for (let ax = 0; ax < 384; ax += 64) {
      g.fillStyle = '#283248';
      g.fillRect(ax, 72, 14, 68);
      g.fillStyle = '#3f4d6a';
      g.fillRect(ax, 72, 2, 68);
      const cx = ax + 39,
        cy = 96;
      g.fillStyle = '#2b354b';
      for (let y = 72; y < 98; y++)
        for (let x = ax + 14; x < ax + 64; x++)
          if ((x - cx) * (x - cx) + (y - cy) * (y - cy) >= 21 * 21) g.fillRect(x, y, 1, 1);
      g.fillStyle = '#445068';
      g.fillRect(ax + 6, 48, 2, 12);
      g.fillStyle = '#ffd588';
      ge.fillStyle = '#ffd588';
      g.fillRect(ax + 5, 45, 4, 3);
      ge.fillRect(ax + 5, 45, 4, 3);
    }
    // Harbor crane silhouette
    g.fillStyle = '#323c52';
    g.fillRect(156, 18, 5, 44);
    g.fillRect(134, 18, 72, 4);
    g.fillStyle = '#ff5846';
    ge.fillStyle = '#ff5846';
    g.fillRect(202, 15, 3, 3);
    ge.fillRect(202, 15, 3, 3);
    return { c, em };
  }

  function buildBg1Gantry() {
    const c = makeCanvas(384, 140);
    const em = makeCanvas(384, 140);
    const g = c.getContext('2d')!;
    const ge = em.getContext('2d')!;
    for (let bx = 14; bx < 384; bx += 128) {
      g.fillStyle = '#2e3746';
      g.fillRect(bx, 30, 8, 110);
      g.fillRect(bx + 62, 30, 8, 110);
      g.fillRect(bx, 30, 70, 7);
      g.fillStyle = '#485468';
      g.fillRect(bx, 30, 2, 110);
      // X-bracing
      g.fillStyle = '#394356';
      for (let t = 0; t < 54; t++) {
        g.fillRect(bx + 8 + t, 37 + t, 2, 2);
        g.fillRect(bx + 8 + t, 91 - t, 2, 2);
      }
      // Cyan neon industrial sign
      g.fillStyle = '#18222a';
      g.fillRect(bx + 23, 41, 24, 9);
      g.fillStyle = '#68e6d8';
      ge.fillStyle = '#68e6d8';
      g.fillRect(bx + 25, 43, 20, 5);
      ge.fillRect(bx + 25, 43, 20, 5);
    }
    return { c, em };
  }

  function buildForeBeams() {
    const c = makeCanvas(384, 140);
    const g = c.getContext('2d')!;
    g.fillStyle = '#151a24';
    g.fillRect(0, 118, 384, 5);
    g.fillStyle = '#2c3547';
    g.fillRect(0, 117, 384, 1);
    g.fillStyle = '#10141c';
    g.fillRect(0, 130, 384, 4);
    for (let x = 0; x < 384; x += 48) {
      g.fillStyle = '#141923';
      g.fillRect(x, 116, 5, 24);
    }
    for (const gx of [46, 238]) {
      g.fillStyle = '#0f131b';
      g.fillRect(gx, 0, 2, 140);
      g.fillRect(gx + 8, 0, 2, 140);
      for (let y = 0; y < 140; y += 16) {
        g.fillRect(gx, y, 10, 2);
        for (let t = 0; t < 8; t++) g.fillRect(gx + 1 + t, y + t * 2, 1, 2);
      }
    }
    return c;
  }

  // Side-view separated chassis (10 slices) + 4-slice wheel (matching our UrhoX car!)
  function buildSideCar() {
    const Wc = 10,
      Lc = 48,
      Hc = 20;
    const bodySlices: HTMLCanvasElement[] = [];
    for (let x = 0; x < Wc; x++) {
      const c = makeCanvas(Lc, Hc);
      const g = c.getContext('2d')!;
      const sh = 0.84 + 0.16 * (x / (Wc - 1));
      const rgb = (r: number, gr: number, b: number) =>
        `rgb(${Math.min(255, Math.round(r * sh))},${Math.min(255, Math.round(gr * sh))},${Math.min(255, Math.round(b * sh))})`;
      // Rocker & bumpers
      if (x >= 1 && x <= Wc - 2) {
        g.fillStyle = rgb(44, 48, 60);
        g.fillRect(2, Hc - 5, Lc - 4, 2);
      }
      g.fillStyle = rgb(198, 208, 222);
      g.fillRect(1, Hc - 7, 3, 3);
      g.fillRect(Lc - 4, Hc - 7, 3, 3);
      // Red wedge chassis
      g.fillStyle = rgb(224, 62, 56);
      g.fillRect(3, Hc - 10, Lc - 6, 5);
      if (x >= 1 && x <= Wc - 2) {
        g.fillStyle = rgb(248, 108, 78);
        g.fillRect(4, Hc - 12, Lc - 8, 2);
        // Cabin & glass
        g.fillStyle = rgb(68, 128, 146);
        g.fillRect(12, Hc - 17, 22, 5);
        g.fillStyle = rgb(224, 62, 56);
        g.fillRect(12, Hc - 17, 3, 5);
        g.fillRect(31, Hc - 17, 3, 5);
        g.fillStyle = rgb(44, 48, 60);
        g.fillRect(21, Hc - 17, 2, 5);
        g.fillStyle = rgb(248, 108, 78);
        g.fillRect(14, Hc - 19, 16, 2);
        // Rear spoiler
        g.fillStyle = rgb(162, 38, 42);
        g.fillRect(3, Hc - 14, 4, 2);
        g.fillStyle = rgb(248, 108, 78);
        g.fillRect(2, Hc - 15, 5, 1);
      }
      // Headlight & taillight pods
      if ((x >= 1 && x <= 3) || (x >= 6 && x <= 8)) {
        g.fillStyle = '#fff2ba';
        g.fillRect(Lc - 4, Hc - 9, 3, 3);
        g.fillStyle = '#ff4034';
        g.fillRect(2, Hc - 9, 2, 3);
      }
      // Carve circular wheel arches on outer skins
      if (x < 3 || x >= Wc - 3) {
        g.globalCompositeOperation = 'destination-out';
        for (const ax of [12, 36]) {
          g.beginPath();
          g.arc(ax, Hc - 5, 5.8, 0, Math.PI * 2);
          g.fill();
        }
        g.globalCompositeOperation = 'source-over';
      }
      bodySlices.push(c);
    }

    const wheelSlices: HTMLCanvasElement[] = [];
    const ws = 13,
      mid = 6;
    for (let s = 0; s < 4; s++) {
      const c = makeCanvas(ws, ws);
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(ws, ws);
      for (let py = 0; py < ws; py++) {
        for (let px = 0; px < ws; px++) {
          const dx = px - mid,
            dy = py - mid,
            r = Math.hypot(dx, dy);
          if (r > 5.8) continue;
          const ang = Math.atan2(dy, dx);
          const spoke = Math.abs(Math.sin(ang * 2.5));
          const d = 4 * (py * ws + px);
          let rr = 34,
            gg = 38,
            bb = 46;
          if (r >= 3.8) {
            const notch = Math.floor(((ang + Math.PI) * 6) / Math.PI) % 2 === 0 && r > 4.9;
            const sh = (notch ? 52 : 30) + s * 4;
            rr = sh;
            gg = sh + 2;
            bb = sh + 8;
          } else if (r >= 1.5) {
            if (s >= 2 && (spoke > 0.56 || r > 3.2)) {
              rr = 208;
              gg = 216;
              bb = 228;
            } else {
              rr = 56;
              gg = 64;
              bb = 78;
            }
          } else {
            rr = s === 3 ? 236 : 154;
            gg = s === 3 ? 98 : 162;
            bb = s === 3 ? 72 : 176;
          }
          img.data[d] = rr;
          img.data[d + 1] = gg;
          img.data[d + 2] = bb;
          img.data[d + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      wheelSlices.push(c);
    }
    return { Wc, Lc, Hc, bodySlices, wheelSlices, ws };
  }

  const skyCanvas = buildSky();
  const bg3 = buildBg3City();
  const bg2 = buildBg2Viaduct();
  const bg1 = buildBg1Gantry();
  const foreCanvas = buildForeBeams();
  const playPreview = makeCanvas(384, 140);
  const carArt = buildSideCar();

  const layers: LayerDef[] = [
    {
      id: 'sky',
      code: 'L0',
      name: '满月夜空 SKY',
      z: 46,
      parallax: 0.06,
      fogWeight: 0.0,
      urhoxApi: 'Plane.mdl + PixelUnlit（不吃雾）',
      enabled: true,
      canvas: skyCanvas,
    },
    {
      id: 'bg3',
      code: 'L1',
      name: '远山与城市 BG3',
      z: 38,
      parallax: 0.22,
      fogWeight: 0.72,
      urhoxApi: 'DiffEmissiveAlpha + Zone 强雾',
      enabled: true,
      canvas: bg3.c,
      emCanvas: bg3.em,
    },
    {
      id: 'bg2',
      code: 'L2',
      name: '跨海石拱桥 BG2',
      z: 22,
      parallax: 0.45,
      fogWeight: 0.42,
      urhoxApi: 'DiffEmissiveAlpha + Zone 中雾',
      enabled: true,
      canvas: bg2.c,
      emCanvas: bg2.em,
    },
    {
      id: 'bg1',
      code: 'L3',
      name: '近景钢架霓虹 BG1',
      z: 9.5,
      parallax: 0.72,
      fogWeight: 0.18,
      urhoxApi: 'DiffEmissiveAlpha + 轻雾',
      enabled: true,
      canvas: bg1.c,
      emCanvas: bg1.em,
    },
    {
      id: 'play',
      code: 'L4',
      name: '主舞台公路/路灯/堆叠车 PLAY',
      z: 0,
      parallax: 1.0,
      fogWeight: 0.0,
      urhoxApi: 'RoadPBR + Point/SpotLight + Z轴车体/分离车轮',
      enabled: true,
      canvas: playPreview,
    },
    {
      id: 'fore',
      code: 'L5',
      name: '前景镂空钢架遮挡 FORE',
      z: -5.0,
      parallax: 1.35,
      fogWeight: 0.0,
      urhoxApi: 'DiffAlpha（Z=-5 高速掠过遮挡）',
      enabled: true,
      canvas: foreCanvas,
    },
  ];

  // Interactive feature state
  const st = {
    tab: 'live' as 'live' | 'explode',
    parallaxOn: true,
    fogOn: true,
    fogDensity: 0.78,
    streetLampsOn: true,
    headlightOn: true,
    emissiveOn: true,
    foreOn: true,
    ambient: 0.32,
    carExplode: 0.0,
    layerSpread: 0.82,
    hoveredLayer: -1,
    paused: false,
    camX: 0,
    carX: 0,
    carV: 58,
    wheelAngle: 0,
    clock: 0,
    manualCam: false,
  };

  // Wire controls
  const bindToggle = (btnId: string, get: () => boolean, set: (v: boolean) => void) => {
    const b = id<HTMLButtonElement>(btnId);
    const sync = () => b.setAttribute('aria-pressed', String(get()));
    b.onclick = () => {
      set(!get());
      sync();
    };
    sync();
  };
  bindToggle(
    'tg-parallax',
    () => st.parallaxOn,
    (v) => (st.parallaxOn = v)
  );
  bindToggle(
    'tg-fog',
    () => st.fogOn,
    (v) => (st.fogOn = v)
  );
  bindToggle(
    'tg-lamps',
    () => st.streetLampsOn,
    (v) => (st.streetLampsOn = v)
  );
  bindToggle(
    'tg-head',
    () => st.headlightOn,
    (v) => (st.headlightOn = v)
  );
  bindToggle(
    'tg-emis',
    () => st.emissiveOn,
    (v) => (st.emissiveOn = v)
  );
  bindToggle(
    'tg-fore',
    () => st.foreOn,
    (v) => {
      st.foreOn = v;
      layers[5].enabled = v;
      renderLayerList();
    }
  );
  bindToggle(
    'tg-pause',
    () => st.paused,
    (v) => (st.paused = v)
  );

  const fogSlider = id<HTMLInputElement>('sl-fog');
  const ambSlider = id<HTMLInputElement>('sl-amb');
  const carExpSlider = id<HTMLInputElement>('sl-car-exp');
  const spreadSlider = id<HTMLInputElement>('sl-spread');
  fogSlider.oninput = () => (st.fogDensity = Number(fogSlider.value));
  ambSlider.oninput = () => (st.ambient = Number(ambSlider.value));
  carExpSlider.oninput = () => (st.carExplode = Number(carExpSlider.value));
  spreadSlider.oninput = () => (st.layerSpread = Number(spreadSlider.value));

  const tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tab]'));
  function setTab(next: 'live' | 'explode') {
    st.tab = next;
    id('pane-live').hidden = next !== 'live';
    id('pane-explode').hidden = next !== 'explode';
    for (const b of tabBtns) b.setAttribute('aria-pressed', String(b.dataset.tab === next));
  }
  for (const b of tabBtns) b.onclick = () => setTab(b.dataset.tab as 'live' | 'explode');

  // Build interactive 6-layer checklist in Explode tab
  const listEl = id('layer-list');
  function renderLayerList() {
    listEl.innerHTML = '';
    layers.forEach((L, idx) => {
      const row = document.createElement('div');
      row.className =
        'lrow' + (st.hoveredLayer === idx ? ' active' : '') + (!L.enabled ? ' off' : '');
      row.onmouseenter = () => (st.hoveredLayer = idx);
      row.onmouseleave = () => (st.hoveredLayer = -1);
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = L.enabled;
      cb.onchange = () => {
        L.enabled = cb.checked;
        if (L.id === 'fore') {
          st.foreOn = cb.checked;
          id('tg-fore').setAttribute('aria-pressed', String(st.foreOn));
        }
        renderLayerList();
      };
      const meta = document.createElement('div');
      meta.innerHTML = `<b>${L.code} · ${L.name}</b><small>Z=${L.z} · 视差 ×${L.parallax.toFixed(2)} · 雾 ${Math.round(L.fogWeight * 100)}%<br>${L.urhoxApi}</small>`;
      row.append(cb, meta);
      listEl.append(row);
    });
  }
  renderLayerList();

  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['a', 'd', 'arrowleft', 'arrowright', ' '].includes(k)) {
      if (document.activeElement?.tagName === 'INPUT') return;
      e.preventDefault();
      if (k === ' ') {
        st.paused = !st.paused;
        id('tg-pause').setAttribute('aria-pressed', String(st.paused));
      } else {
        keys.add(k);
        st.manualCam = true;
      }
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  // Reusable offscreen buffer for per-layer fog tinting (masks strictly to each layer's alpha).
  const fogBuf = document.createElement('canvas');
  const fogCtx = fogBuf.getContext('2d')!;

  // Draw a repeating pixel art layer with optional fog tint + emissive glow pass
  function drawTiledLayer(
    g: CanvasRenderingContext2D,
    layer: LayerDef,
    camX: number,
    w: number,
    h: number,
    scaleY: number
  ) {
    if (!layer.enabled) return;
    const par = st.parallaxOn ? layer.parallax : 1.0;
    const srcW = layer.canvas.width,
      srcH = layer.canvas.height;
    const drawW = srcW * scaleY,
      drawH = srcH * scaleY;
    const y0 = h - drawH;
    const shift = (((camX * par) % drawW) + drawW) % drawW;

    g.save();
    g.imageSmoothingEnabled = false;
    if (layer.id === 'sky') {
      for (let x = -shift; x < w; x += drawW) {
        g.drawImage(layer.canvas, x, 0, drawW, h);
      }
    } else if (st.fogOn && layer.fogWeight > 0) {
      const bw = Math.max(1, Math.ceil(w));
      const bh = Math.max(1, Math.ceil(drawH));
      if (fogBuf.width !== bw || fogBuf.height !== bh) {
        fogBuf.width = bw;
        fogBuf.height = bh;
      }
      fogCtx.clearRect(0, 0, bw, bh);
      fogCtx.imageSmoothingEnabled = false;
      fogCtx.globalCompositeOperation = 'source-over';
      for (let x = -shift; x < w; x += drawW) {
        fogCtx.drawImage(layer.canvas, x, 0, drawW, drawH);
      }
      const alpha = Math.min(0.86, layer.fogWeight * st.fogDensity);
      fogCtx.globalCompositeOperation = 'source-atop';
      fogCtx.fillStyle = `rgba(18,32,58,${alpha.toFixed(3)})`;
      fogCtx.fillRect(0, 0, bw, bh);
      fogCtx.globalCompositeOperation = 'source-over';
      g.drawImage(fogBuf, 0, y0);
      if (st.emissiveOn && layer.emCanvas) {
        for (let x = -shift; x < w; x += drawW) {
          g.drawImage(layer.emCanvas, x, y0, drawW, drawH);
        }
      }
    } else {
      for (let x = -shift; x < w; x += drawW) {
        g.drawImage(layer.canvas, x, y0, drawW, drawH);
      }
      if (st.emissiveOn && layer.emCanvas) {
        for (let x = -shift; x < w; x += drawW) {
          g.drawImage(layer.emCanvas, x, y0, drawW, drawH);
        }
      }
    }
    g.restore();
  }

  // Draw Play Stage (L4): road deck, streetlamps, piers + shadows, and separated-wheel 2.5D stacked car!
  function drawPlayStage(g: CanvasRenderingContext2D, camX: number, w: number, h: number) {
    const roadY = Math.round(h * 0.73);
    const roadH = h - roadY;
    // Road deck + hazard curb + dashes
    g.fillStyle = '#252c38';
    g.fillRect(0, roadY, w, roadH);
    g.fillStyle = '#364050';
    g.fillRect(0, roadY, w, 4);
    const dashShift = ((camX % 64) + 64) % 64;
    for (let x = -dashShift; x < w; x += 64) {
      g.fillStyle = '#c49844';
      g.fillRect(x, roadY + 2, 24, 3);
      g.fillStyle = '#d4b46499';
      g.fillRect(x + 8, roadY + Math.round(roadH * 0.42), 28, 3);
    }

    // Streetlamps + Bridge Piers (every 260 px in world space)
    const period = 260;
    const baseIdx = Math.floor((camX - 180) / period);
    const lampScreenXs: number[] = [];
    for (let i = baseIdx; i <= baseIdx + 4; i++) {
      const worldX = i * period;
      const sx = worldX - camX + w * 0.5;
      if (sx < -160 || sx > w + 160) continue;
      lampScreenXs.push(sx);

      // Concrete bridge pier right beside lamp
      const pierX = sx + 88;
      g.fillStyle = '#2c3546';
      g.fillRect(pierX, roadY - 126, 20, 126);
      g.fillStyle = '#48566e';
      g.fillRect(pierX, roadY - 126, 4, 126);
      // Real-time directional shadow cast by pier away from streetlamp!
      if (st.streetLampsOn) {
        g.fillStyle = 'rgba(6,10,18,0.52)';
        g.beginPath();
        g.moveTo(pierX + 20, roadY - 126);
        g.lineTo(pierX + 76, roadY);
        g.lineTo(pierX + 20, roadY);
        g.closePath();
        g.fill();
      }

      // Streetlamp pole & arm
      g.fillStyle = '#252e3c';
      g.fillRect(sx - 3, roadY - 166, 6, 166);
      g.fillRect(sx - 3, roadY - 166, 32, 5);
      // Bulb
      g.fillStyle = st.streetLampsOn ? '#fff2c4' : '#3e4654';
      g.fillRect(sx + 18, roadY - 161, 14, 5);

      // Warm PointLight cone + road pool + subtle bloom halo
      if (st.streetLampsOn) {
        const lx = sx + 25,
          ly = roadY - 158;
        const cone = g.createRadialGradient(lx, ly + 42, 6, lx, ly + 88, 155);
        cone.addColorStop(0, 'rgba(255,196,108,0.34)');
        cone.addColorStop(0.55, 'rgba(255,172,86,0.12)');
        cone.addColorStop(1, 'rgba(255,160,72,0)');
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = cone;
        g.beginPath();
        g.moveTo(lx - 14, ly);
        g.lineTo(lx + 14, ly);
        g.lineTo(lx + 145, roadY + 34);
        g.lineTo(lx - 145, roadY + 34);
        g.closePath();
        g.fill();
        if (st.emissiveOn) {
          const halo = g.createRadialGradient(lx, ly, 2, lx, ly, 36);
          halo.addColorStop(0, 'rgba(255,234,174,0.75)');
          halo.addColorStop(1, 'rgba(255,190,108,0)');
          g.fillStyle = halo;
          g.fillRect(lx - 38, ly - 38, 76, 76);
        }
        g.restore();
      }
    }

    // Separated-Wheel 2.5D Side-View Stacked Car on Play Stage!
    const carScreenOffset = st.carX - camX; // relative to screen center -> drives 2.5D perspective!
    const camZ = -240,
      focal = 320,
      unit = 2.65;
    const proj = (wx: number, wy: number, wz: number) => {
      const dz = Math.max(40, wz - camZ);
      const k = focal / dz;
      return { sx: w * 0.5 + wx * k, sy: roadY + 12 - wy * k, scale: k };
    };

    // Car contact shadow
    const shP = proj(carScreenOffset, 0, 0);
    g.fillStyle = 'rgba(6,10,18,0.62)';
    g.beginPath();
    g.ellipse(shP.sx, shP.sy + 3, 62 * shP.scale, 10 * shP.scale, 0, 0, Math.PI * 2);
    g.fill();

    // Car headlight SpotLight beam!
    if (st.headlightOn) {
      const hp = proj(carScreenOffset + 22 * unit, 8 * unit, 0);
      const beam = g.createRadialGradient(hp.sx, hp.sy, 4, hp.sx + 100, hp.sy + 14, 150);
      beam.addColorStop(0, 'rgba(255,244,196,0.45)');
      beam.addColorStop(0.55, 'rgba(255,232,168,0.14)');
      beam.addColorStop(1, 'rgba(255,232,168,0)');
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(hp.sx, hp.sy - 5);
      g.lineTo(hp.sx + 175, hp.sy - 28);
      g.lineTo(hp.sx + 185, hp.sy + 36);
      g.lineTo(hp.sx, hp.sy + 8);
      g.closePath();
      g.fill();
      g.restore();
    }

    // Build depth-sorted slices for far wheels + 10 chassis slices + near wheels
    const drawItems: { wz: number; o: number; fn: () => void }[] = [];
    const sliceStep = (1.15 + st.carExplode * 2.5) * unit;
    const bounce = st.paused ? 0 : Math.sin(st.clock * 12) * 1.1;
    const pitch = st.paused ? 0 : Math.sin(st.clock * 0.65) * 0.025;
    const lift = st.carExplode * 14;

    const addWheels = (sideSign: number, zBase: number, ord: number) => {
      const zPush = sideSign * st.carExplode * 28;
      for (const ax of [12, 36]) {
        const wx = carScreenOffset + (ax - carArt.Lc * 0.5) * unit;
        const wy = 4.8 * unit;
        for (let s = 0; s < 4; s++) {
          const wz =
            zBase + zPush + (sideSign > 0 ? s - 1.5 : 1.5 - s) * (0.9 + st.carExplode * 1.2) * unit;
          const sl = carArt.wheelSlices[s];
          drawItems.push({
            wz,
            o: ord + s,
            fn: () => {
              const p = proj(wx, wy, wz);
              const sz = carArt.ws * unit * p.scale;
              g.save();
              g.imageSmoothingEnabled = false;
              g.translate(p.sx, p.sy);
              g.rotate(st.wheelAngle);
              g.drawImage(sl, -sz / 2, -sz / 2, sz, sz);
              g.restore();
            },
          });
        }
      }
    };

    addWheels(1, (carArt.Wc * 0.5 - 1.5) * sliceStep, 10);
    for (let x = 0; x < carArt.Wc; x++) {
      const depthIdx = (carArt.Wc - 1) * 0.5 - x;
      const wz = depthIdx * sliceStep;
      const sl = carArt.bodySlices[x];
      drawItems.push({
        wz,
        o: 100 + x,
        fn: () => {
          const p = proj(carScreenOffset, carArt.Hc * 0.5 * unit + bounce + lift, wz);
          const sw = carArt.Lc * unit * p.scale,
            sh = carArt.Hc * unit * p.scale;
          g.save();
          g.imageSmoothingEnabled = false;
          g.translate(p.sx, p.sy);
          g.rotate(-pitch);
          g.drawImage(sl, -sw / 2, -sh / 2, sw, sh);
          g.restore();
        },
      });
    }
    addWheels(-1, -(carArt.Wc * 0.5 - 1.5) * sliceStep, 200);
    drawItems.sort((a, b) => (b.wz !== a.wz ? b.wz - a.wz : a.o - b.o));
    for (const it of drawItems) it.fn();

    // Subtle warm top-light sheen on car when passing directly under a streetlamp!
    if (st.streetLampsOn) {
      const carMidX = shP.sx;
      for (const lx of lampScreenXs) {
        const dist = Math.abs(carMidX - (lx + 25));
        if (dist < 110) {
          const k = (1 - dist / 110) * 0.24;
          g.save();
          g.globalCompositeOperation = 'lighter';
          g.fillStyle = `rgba(255,204,120,${k.toFixed(3)})`;
          g.beginPath();
          g.ellipse(carMidX, shP.sy - 24, 58, 22, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
    }

    // Ambient darkness veil (adjustable via Ambient slider)
    const darkAlpha = Math.max(0, (1 - st.ambient) * 0.45);
    if (darkAlpha > 0.01) {
      g.fillStyle = `rgba(6,10,20,${darkAlpha.toFixed(3)})`;
      g.fillRect(0, 0, w, h);
    }
  }

  // ---- 2. Render Live Stage (Tab 1) ----
  function drawLive() {
    sg.clearRect(0, 0, W, H);
    sg.fillStyle = '#0c1220';
    sg.fillRect(0, 0, W, H);
    const scaleY = H / 140;
    drawTiledLayer(sg, layers[0], st.camX, W, H, scaleY);
    drawTiledLayer(sg, layers[1], st.camX, W, H, scaleY);
    drawTiledLayer(sg, layers[2], st.camX, W, H, scaleY);
    drawTiledLayer(sg, layers[3], st.camX, W, H, scaleY);
    if (layers[4].enabled) drawPlayStage(sg, st.camX, W, H);
    drawTiledLayer(sg, layers[5], st.camX, W, H, scaleY);

    // Compact status overlay
    sg.fillStyle = 'rgba(10,15,24,0.78)';
    sg.fillRect(10, 10, 392, 26);
    sg.fillStyle = '#ffdba8';
    sg.font = '12px system-ui, "PingFang SC", sans-serif';
    sg.fillText(
      `6层视差:${st.parallaxOn ? '开' : '关(平面)'}  分层雾:${st.fogOn ? '开' : '关'}  路灯:${st.streetLampsOn ? '开' : '关'}  车灯:${st.headlightOn ? '开' : '关'}  前景:${st.foreOn ? '开' : '关'}`,
      18,
      27
    );
  }

  // ---- 3. Render Isometric 6-Layer Exploder (Tab 2) ----
  function drawExploder() {
    // Refresh live play layer snapshot into playPreview canvas
    const pg = playPreview.getContext('2d')!;
    pg.clearRect(0, 0, 384, 140);
    pg.save();
    pg.scale(384 / W, 140 / H);
    drawPlayStage(pg, st.camX, W, H);
    pg.restore();

    const ew = explodeCanvas.width,
      eh = explodeCanvas.height;
    eg.fillStyle = '#111824';
    eg.fillRect(0, 0, ew, eh);
    // Subtle isometric grid lines
    eg.strokeStyle = '#1d293a';
    eg.lineWidth = 1;
    for (let x = 0; x < ew; x += 36) {
      eg.beginPath();
      eg.moveTo(x, 0);
      eg.lineTo(x, eh);
      eg.stroke();
    }

    const spread = st.layerSpread;
    const cardW = 246,
      cardH = 128;
    const startX = 36,
      stepX = 62 * spread + 8;
    const startY = 34,
      stepY = 24 * spread + 4;

    // Draw back-to-front (L0 sky -> L5 fore) as skewed 3D glass plates!
    layers.forEach((L, idx) => {
      const bx = startX + idx * stepX;
      const by = startY + idx * stepY;
      const isHot = st.hoveredLayer === idx;
      const dimmed = st.hoveredLayer >= 0 && !isHot;

      eg.save();
      eg.globalAlpha = !L.enabled ? 0.16 : dimmed ? 0.35 : 1.0;
      // Isometric shear transform: slight vertical tilt so depth separation reads in 3D!
      eg.translate(bx, by);
      eg.transform(0.86, 0.14 * spread, 0, 0.96, 0, 0);

      // Plate backdrop & frame
      eg.fillStyle = 'rgba(14,22,36,0.72)';
      eg.fillRect(0, 0, cardW, cardH);
      eg.imageSmoothingEnabled = false;
      eg.drawImage(L.canvas, 0, 0, cardW, cardH);
      if (st.fogOn && L.fogWeight > 0) {
        eg.fillStyle = `rgba(18,32,58,${(L.fogWeight * st.fogDensity * 0.75).toFixed(2)})`;
        eg.fillRect(0, 0, cardW, cardH);
      }
      if (st.emissiveOn && L.emCanvas) eg.drawImage(L.emCanvas, 0, 0, cardW, cardH);

      eg.strokeStyle = isHot ? '#ffbe78' : L.enabled ? '#4b6584' : '#2d3748';
      eg.lineWidth = isHot ? 2.5 : 1.2;
      eg.strokeRect(0, 0, cardW, cardH);

      // Badge on top-left corner of plate
      eg.fillStyle = isHot ? '#ffbe78' : '#162234ee';
      eg.fillRect(0, 0, 124, 20);
      eg.fillStyle = isHot ? '#161b24' : '#e6eef8';
      eg.font = 'bold 11px system-ui, "PingFang SC", sans-serif';
      eg.fillText(`${L.code} Z=${L.z} ×${L.parallax.toFixed(2)}`, 6, 14);
      eg.restore();
    });

    // Depth axis arrow along bottom-left -> bottom-right
    eg.strokeStyle = '#6ad0c8';
    eg.lineWidth = 1.5;
    eg.beginPath();
    eg.moveTo(28, eh - 18);
    eg.lineTo(ew - 32, eh - 18);
    eg.stroke();
    eg.fillStyle = '#6ad0c8';
    eg.font = '12px system-ui, "PingFang SC", sans-serif';
    eg.fillText(
      '远景 Z=46（慢速 + 强雾）  ──────────────────────────────▶  前景 Z=-5（高速 + 遮挡）',
      36,
      eh - 24
    );
  }

  let visible = true,
    prev = 0,
    raf = 0;

  function tick(t: number) {
    raf = 0;
    if (!visible || document.hidden) return;
    const dt = prev ? Math.min(0.05, (t - prev) / 1000) : 0;
    prev = t;

    const left = keys.has('a') || keys.has('arrowleft');
    const right = keys.has('d') || keys.has('arrowright');
    if (left || right) {
      const v = (right ? 1 : -1) * 120;
      st.carX += v * dt;
      st.camX += (st.carX - st.camX) * (1 - Math.exp(-5 * dt));
      st.wheelAngle += (v * dt) / 16;
    } else if (!st.paused) {
      st.clock += dt;
      const v = 56 + Math.sin(st.clock * 0.45) * 28;
      st.carX += v * dt;
      // Gentle lead/lag so the 2.5D stacked car drifts across viewport & shows perspective thickness
      const targetCam = st.carX - Math.sin(st.clock * 0.65) * 95;
      st.camX += (targetCam - st.camX) * (1 - Math.exp(-3.5 * dt));
      st.wheelAngle += (v * dt) / 16;
    }

    if (st.tab === 'live') drawLive();
    else drawExploder();
    raf = requestAnimationFrame(tick);
  }

  function resume() {
    cancelAnimationFrame(raf);
    prev = 0;
    if (visible && !document.hidden) raf = requestAnimationFrame(tick);
  }

  window.addEventListener('message', (e) => {
    if (
      e.source === parent &&
      e.origin === location.origin &&
      e.data?.type === 'maker:sprite-stacking-visibility'
    ) {
      visible = e.data.visible === true;
      resume();
    }
  });
  document.addEventListener('visibilitychange', resume);
  setTab('live');
  resume();
}
