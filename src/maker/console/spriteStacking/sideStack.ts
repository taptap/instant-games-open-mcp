import type { CarAsset } from './car.js';
import type { VehicleSpec } from './fleet.js';

/**
 * Side-view 2.5D sprite stacking with separated rotating wheels / animated limbs.
 * Re-slices any 4-view vehicle's Z-layer stack along the X (depth) axis and renders each
 * 2D pixel slice through a real perspective camera (matching UrhoX's native Plane.mdl Z-stack),
 * so moving left/center/right naturally reveals front/side/rear 2.5D thickness.
 */
export function makeSideStack(
  canvas: HTMLCanvasElement,
  initialAsset: CarAsset,
  initialSpec: VehicleSpec
) {
  const g = canvas.getContext('2d')!;
  const W = canvas.width,
    H = canvas.height;

  interface WheelCfg {
    axles: number[]; // along car length (0..len)
    wheelY: number; // height from bottom (px)
    radius: number; // wheel radius in px
    farX: number; // far-side depth offset from center
    nearX: number; // near-side depth offset from center
    kind: 'wheel' | 'track' | 'mech';
  }

  function makeCanvas(w: number, h: number) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function wheelConfigFor(spec: VehicleSpec): WheelCfg {
    if (spec.id === 'mech') {
      return {
        axles: [spec.length * 0.5],
        wheelY: 0,
        radius: 6,
        farX: -spec.w * 0.28,
        nearX: spec.w * 0.28,
        kind: 'mech',
      };
    }
    if (spec.id === 'tank') {
      // Quad-track Apocalypse Tank road wheels (3 in rear track pod + 3 in front track pod!)
      return {
        axles: [8, 13, 18, 28, 33, 38],
        wheelY: 3.4,
        radius: 3.1,
        farX: -spec.w * 0.44,
        nearX: spec.w * 0.44,
        kind: 'track',
      };
    }
    if (spec.id === 'armored') {
      // Battle Fortress: 3 massive axles (6 giant armored wheels!)
      return {
        axles: [9, 22, 35],
        wheelY: 4.3,
        radius: 4.3,
        farX: -spec.w * 0.45,
        nearX: spec.w * 0.45,
        kind: 'wheel',
      };
    }
    if (spec.id === 'police') {
      // American Black-and-White Interceptor: matches exact 3.6px wheel arch proportion
      return {
        axles: [9, 32],
        wheelY: 3.5,
        radius: 3.6,
        farX: -spec.w * 0.44,
        nearX: spec.w * 0.44,
        kind: 'wheel',
      };
    }
    // Sleek low-slung sports coupe: crisp 3.1px sports wheels seated cleanly inside arches
    return {
      axles: [9.5, 29.5],
      wheelY: 3.0,
      radius: 3.1,
      farX: -spec.w * 0.43,
      nearX: spec.w * 0.43,
      kind: 'wheel',
    };
  }

  function buildWheelSlices(radius: number, isTrack: boolean, chunkyTread: boolean) {
    const size = Math.max(7, Math.ceil(radius * 2) + 1);
    const mid = (size - 1) / 2;
    const slices: HTMLCanvasElement[] = [];
    for (let s = 0; s < 4; s++) {
      const c = makeCanvas(size, size);
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(size, size);
      for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
          const dx = px - mid,
            dy = py - mid,
            r = Math.hypot(dx, dy);
          if (r > radius + 0.15) continue;
          const ang = Math.atan2(dy, dx);
          const spoke = Math.abs(Math.sin(ang * (isTrack ? 2 : 2.5)));
          const d = 4 * (py * size + px);
          let rr = 34,
            gg = 38,
            bb = 46;
          if (r >= radius * 0.62) {
            const notch =
              chunkyTread &&
              Math.floor(((ang + Math.PI) * 6) / Math.PI) % 2 === 0 &&
              r > radius * 0.82;
            const sh = (notch ? 54 : 30) + s * 4;
            rr = isTrack ? sh + 12 : sh;
            gg = isTrack ? sh + 14 : sh + 2;
            bb = isTrack ? sh + 6 : sh + 8;
          } else if (r >= radius * 0.24) {
            if (s >= 2 && (spoke > 0.56 || r > radius * 0.52)) {
              rr = isTrack ? 156 : 210;
              gg = isTrack ? 162 : 218;
              bb = isTrack ? 136 : 230;
            } else {
              rr = 56;
              gg = 62;
              bb = 76;
            }
          } else {
            rr = s === 3 ? (isTrack ? 220 : 196) : 148;
            gg = s === 3 ? (isTrack ? 96 : 204) : 156;
            bb = s === 3 ? (isTrack ? 72 : 216) : 170;
          }
          img.data[d] = rr;
          img.data[d + 1] = gg;
          img.data[d + 2] = bb;
          img.data[d + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      slices.push(c);
    }
    return { size, slices };
  }

  interface SideBundle {
    spec: VehicleSpec;
    cfg: WheelCfg;
    // Depth-ordered side slices (x = 0 far .. w-1 near), each length x height
    bodySlices: HTMLCanvasElement[];
    // Optional mech separated legs (far leg slices & near leg slices)
    farLegSlices: HTMLCanvasElement[];
    nearLegSlices: HTMLCanvasElement[];
    wheelArt: { size: number; slices: HTMLCanvasElement[] };
    stripPreview: HTMLCanvasElement;
  }

  function buildSideBundle(asset: CarAsset, spec: VehicleSpec): SideBundle {
    const { w, length, height } = spec;
    const cfg = wheelConfigFor(spec);
    // Read all Z layers once into raw pixel arrays
    const zData = asset.layers.map(
      (layer) => layer.getContext('2d')!.getImageData(0, 0, w, length).data
    );
    const bodySlices: HTMLCanvasElement[] = [];
    const farLegSlices: HTMLCanvasElement[] = [];
    const nearLegSlices: HTMLCanvasElement[] = [];

    const isWheelWell = (x: number, y: number, z: number) => {
      if (cfg.kind === 'mech') return false;
      const outerDepth = spec.id === 'tank' ? 7 : spec.id === 'armored' ? 6 : 5;
      const nearOuter = x < outerDepth || x >= w - outerDepth;
      if (!nearOuter) return false;
      for (const ax of cfg.axles) {
        const dy = y - ax,
          dz = z - cfg.wheelY;
        if (dy * dy + dz * dz <= (cfg.radius + 0.65) * (cfg.radius + 0.65)) return true;
      }
      return false;
    };

    for (let x = 0; x < w; x++) {
      const c = makeCanvas(length, height);
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(length, height);
      const legFar = cfg.kind === 'mech' ? makeCanvas(length, height) : null;
      const legNear = cfg.kind === 'mech' ? makeCanvas(length, height) : null;
      const lfImg = legFar ? legFar.getContext('2d')!.createImageData(length, height) : null;
      const lnImg = legNear ? legNear.getContext('2d')!.createImageData(length, height) : null;

      // Subtle depth shading: far side slightly cooler/darker, near side brighter
      const depthShade = 0.84 + 0.16 * (x / Math.max(1, w - 1));
      for (let z = 0; z < height; z++) {
        const row = height - 1 - z;
        const layer = zData[z];
        for (let y = 0; y < length; y++) {
          const src = 4 * (y * w + x);
          if (!layer[src + 3]) continue;
          if (isWheelWell(x, y, z)) continue;
          // Car nose sits at y = length-1 (right side of side-view canvas!)
          const dst = 4 * (row * length + y);
          const rr = Math.min(255, Math.round(layer[src] * depthShade));
          const gg = Math.min(255, Math.round(layer[src + 1] * depthShade));
          const bb = Math.min(255, Math.round(layer[src + 2] * depthShade));

          if (cfg.kind === 'mech' && z < 23) {
            // Separate bipedal legs (x < w/2 = far leg, x >= w/2 = near leg) for walking cycle!
            const target = x < w / 2 ? lfImg! : lnImg!;
            target.data[dst] = rr;
            target.data[dst + 1] = gg;
            target.data[dst + 2] = bb;
            target.data[dst + 3] = 255;
          } else {
            img.data[dst] = rr;
            img.data[dst + 1] = gg;
            img.data[dst + 2] = bb;
            img.data[dst + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      bodySlices.push(c);
      if (legFar && lfImg) {
        legFar.getContext('2d')!.putImageData(lfImg, 0, 0);
        farLegSlices.push(legFar);
      }
      if (legNear && lnImg) {
        legNear.getContext('2d')!.putImageData(lnImg, 0, 0);
        nearLegSlices.push(legNear);
      }
    }

    const wheelArt = buildWheelSlices(
      cfg.radius,
      cfg.kind === 'track',
      spec.id === 'armored' || spec.id === 'tank'
    );

    // Compact horizontal preview strip of depth slices (sampled up to 10 slices + wheel slice)
    const step = Math.max(1, Math.floor(w / 10));
    const shown: HTMLCanvasElement[] = [];
    for (let x = 0; x < w; x += step) shown.push(bodySlices[x]);
    const preview = makeCanvas(
      shown.length * (length + 2) + (cfg.kind !== 'mech' ? wheelArt.size + 10 : 0),
      height
    );
    const pctx = preview.getContext('2d')!;
    pctx.imageSmoothingEnabled = false;
    shown.forEach((sl, idx) => pctx.drawImage(sl, idx * (length + 2), 0));
    if (cfg.kind !== 'mech') {
      pctx.drawImage(
        wheelArt.slices[3],
        shown.length * (length + 2) + 6,
        Math.max(0, height - wheelArt.size)
      );
    }

    return { spec, cfg, bodySlices, farLegSlices, nearLegSlices, wheelArt, stripPreview: preview };
  }

  let bundle = buildSideBundle(initialAsset, initialSpec);
  const el = <T extends HTMLElement>(name: string) => document.getElementById(name) as T | null;

  const explodeInput = el<HTMLInputElement>('side-explode');
  const panInput = el<HTMLInputElement>('side-pan');
  const speedInput = el<HTMLInputElement>('side-speed');
  const playBtn = el<HTMLButtonElement>('side-play');
  const highlightBtn = el<HTMLButtonElement>('side-highlight');
  const stripCanvas = el<HTMLCanvasElement>('side-strip');
  const infoEl = el<HTMLElement>('side-info');

  let playing = true,
    highlightParts = false,
    carX = -95,
    carSpeed = 75,
    wheelAngle = 0,
    clock = 0,
    explode = 0,
    manualPan = false,
    manualX = 0;

  const keys = new Set<string>();
  let enabled = false;

  function updateStrip() {
    if (!stripCanvas) return;
    stripCanvas.width = bundle.stripPreview.width;
    stripCanvas.height = bundle.stripPreview.height;
    const ctx = stripCanvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, stripCanvas.width, stripCanvas.height);
    ctx.drawImage(bundle.stripPreview, 0, 0);
    if (infoEl) {
      const partText =
        bundle.cfg.kind === 'mech'
          ? '躯干景深切片 + 左右双腿独立迈步摆动'
          : bundle.cfg.kind === 'track'
            ? '车体景深切片 + 12 个独立旋转负重轮'
            : `车身 ${bundle.spec.w} 层景深切片 + ${bundle.cfg.axles.length * 2} 个独立 4 层旋转车轮`;
      infoEl.textContent = `${bundle.spec.label}：${partText}（同一份四视图沿 X 景深轴重切）`;
    }
  }

  function syncButtons() {
    if (playBtn) playBtn.textContent = playing ? '暂停行驶' : '继续行驶';
    if (highlightBtn) highlightBtn.setAttribute('aria-pressed', String(highlightParts));
  }

  if (explodeInput) explodeInput.oninput = () => (explode = Number(explodeInput.value));
  if (panInput)
    panInput.oninput = () => {
      manualPan = true;
      manualX = Number(panInput.value);
      carX = manualX;
    };
  if (speedInput) speedInput.oninput = () => (carSpeed = Number(speedInput.value));
  if (playBtn)
    playBtn.onclick = () => {
      playing = !playing;
      if (playing) manualPan = false;
      syncButtons();
    };
  if (highlightBtn)
    highlightBtn.onclick = () => {
      highlightParts = !highlightParts;
      syncButtons();
    };

  window.addEventListener('keydown', (e) => {
    if (!enabled) return;
    const k = e.key.toLowerCase();
    if (['a', 'd', 'arrowleft', 'arrowright', 'e', ' '].includes(k)) {
      e.preventDefault();
      if (k === 'e' && explodeInput) {
        explode = explode > 0.5 ? 0 : 1;
        explodeInput.value = String(explode);
      } else if (k === ' ') {
        playing = !playing;
        syncButtons();
      } else {
        keys.add(k);
        manualPan = true;
      }
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  // Natural telephoto-like perspective camera (~44° horizontal FOV, matching UrhoX 2.5D camera!)
  // Keeps near-to-far size ratio gentle (~1.12x) so low-slung cars stay sleek at screen edges
  // while still revealing crisp front/side/rear 2.5D depth.
  const CAM_Z = -580;
  const CAM_Y = 26;
  const FOCAL = 790;
  function project(wx: number, wy: number, wz: number) {
    const dz = Math.max(80, wz - CAM_Z);
    const k = FOCAL / dz;
    return {
      sx: W * 0.5 + wx * k,
      sy: H * 0.68 - (wy - CAM_Y) * k,
      scale: k,
      dz,
    };
  }

  function draw(dt: number) {
    clock += dt;
    const left = keys.has('a') || keys.has('arrowleft');
    const right = keys.has('d') || keys.has('arrowright');
    let vel = 0;
    if (left || right) {
      vel = (right ? 1 : -1) * Math.max(60, carSpeed);
      carX = Math.max(-165, Math.min(165, carX + vel * dt));
      manualX = carX;
      if (panInput) panInput.value = String(Math.round(carX));
    } else if (playing && !manualPan) {
      // Smooth continuous pass across left -> center -> right so user sees front/side/rear 2.5D shift!
      const span = 138;
      const omega = Math.max(0.25, carSpeed / 120);
      const prevX = carX;
      carX = Math.sin(clock * omega) * span;
      vel = dt > 0 ? (carX - prevX) / dt : carSpeed;
      if (panInput) panInput.value = String(Math.round(carX));
    } else if (playing) {
      vel = carSpeed;
    }

    const { spec, cfg } = bundle;
    const unit =
      (spec.id === 'mech' ? 2.15 : spec.id === 'tank' || spec.id === 'armored' ? 2.65 : 2.9) *
      (spec.scale ?? 1);
    const wheelRWorld = cfg.radius * unit;
    if (wheelRWorld > 0.1) wheelAngle += (vel * dt) / wheelRWorld;

    // Background studio stage with subtle perspective road grid
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#131d26');
    sky.addColorStop(0.62, '#1d2d37');
    sky.addColorStop(1, '#141c24');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    // Subtle horizon & perspective road deck
    const roadTop = project(-600, 0, 140).sy;
    g.fillStyle = '#252d38';
    g.fillRect(0, roadTop, W, H - roadTop);
    g.strokeStyle = '#334252';
    g.lineWidth = 1;
    for (let gx = -520; gx <= 520; gx += 44) {
      const a = project(gx - ((clock * (playing ? 32 : 0)) % 44), 0, -55);
      const b = project(gx - ((clock * (playing ? 32 : 0)) % 44), 0, 130);
      g.beginPath();
      g.moveTo(a.sx, a.sy);
      g.lineTo(b.sx, b.sy);
      g.stroke();
    }
    // Road centerline dashes
    g.fillStyle = '#d9b56a99';
    const dashScroll = (clock * (playing ? Math.abs(carSpeed) * 0.6 : 0)) % 48;
    for (let dx = -440; dx <= 440; dx += 48) {
      const p0 = project(dx - dashScroll, 0.2, 0);
      const p1 = project(dx + 22 - dashScroll, 0.2, 0);
      g.fillRect(p0.sx, p0.sy - 1.5, Math.max(2, p1.sx - p0.sx), 3);
    }

    // Contact shadow on road
    const shadowP = project(carX, 0, 0);
    g.fillStyle = '#0a0f168c';
    g.beginPath();
    g.ellipse(
      shadowP.sx,
      shadowP.sy + 3,
      spec.length * unit * 0.52 * shadowP.scale,
      spec.w * unit * 0.28 * shadowP.scale,
      0,
      0,
      Math.PI * 2
    );
    g.fill();

    // Assemble depth-sorted draw items (far +Z -> near -Z) so far wheels, chassis slices, and near wheels interleave cleanly!
    const items: { wz: number; order: number; draw: () => void }[] = [];
    const sliceStep = (0.94 + explode * 2.5) * unit;
    const bounce = playing ? Math.sin(clock * 11) * 0.55 * (Math.abs(vel) > 5 ? 1 : 0.2) : 0;
    const pitch = Math.max(-0.04, Math.min(0.04, (vel / 220) * 0.028));
    const lift = explode * 18;

    const pushWheelSet = (sideSign: number, zBase: number, orderBase: number) => {
      if (cfg.kind === 'mech') return;
      const zPush = sideSign * explode * 32;
      const ws = bundle.wheelArt.size;
      for (let ai = 0; ai < cfg.axles.length; ai++) {
        const ax = cfg.axles[ai];
        const wx = carX + (ax - spec.length * 0.5) * unit;
        const wy = cfg.wheelY * unit + (playing ? Math.sin(clock * 14 + ai * 1.7) * 0.35 : 0);
        for (let s = 0; s < 4; s++) {
          // Far side (+Z): s=3 faces +Z outward; Near side (-Z): s=3 faces -Z outward
          const localZ = (sideSign > 0 ? s - 1.5 : 1.5 - s) * (0.72 + explode * 1.4) * unit;
          const wz = zBase + zPush + localZ;
          const sl = bundle.wheelArt.slices[s];
          items.push({
            wz,
            order: orderBase + s,
            draw: () => {
              const p = project(wx, wy, wz);
              const pxSize = ws * unit * p.scale;
              g.save();
              g.imageSmoothingEnabled = false;
              g.translate(p.sx, p.sy);
              g.rotate(wheelAngle);
              g.drawImage(sl, -pxSize / 2, -pxSize / 2, pxSize, pxSize);
              if (highlightParts && s === 3) {
                g.strokeStyle = '#6fe3d0';
                g.lineWidth = 1.4;
                g.beginPath();
                g.arc(0, 0, cfg.radius * unit * p.scale + 2, 0, Math.PI * 2);
                g.stroke();
              }
              g.restore();
            },
          });
        }
      }
    };

    // Far-side wheels (+Z)
    pushWheelSet(1, (spec.w * 0.5 - 2.1) * sliceStep, 10);

    // Body slices (x = 0 far +Z .. x = w-1 near -Z)
    for (let x = 0; x < spec.w; x++) {
      const depthIdx = (spec.w - 1) * 0.5 - x; // +half (far) .. -half (near)
      const wz = depthIdx * sliceStep;
      const sl = bundle.bodySlices[x];
      const fLeg = bundle.farLegSlices[x];
      const nLeg = bundle.nearLegSlices[x];
      const bodyW = spec.length * unit;
      const bodyH = spec.height * unit;

      items.push({
        wz,
        order: 100 + x,
        draw: () => {
          const wy = bodyH * 0.5 + bounce + lift;
          const p = project(carX, wy, wz);
          const sw = bodyW * p.scale,
            sh = bodyH * p.scale;
          g.save();
          g.imageSmoothingEnabled = false;
          g.translate(p.sx, p.sy);
          g.rotate(-pitch);
          g.drawImage(sl, -sw / 2, -sh / 2, sw, sh);
          if (highlightParts && (x === 0 || x === spec.w - 1)) {
            g.strokeStyle = '#ffbe7a88';
            g.lineWidth = 1;
            g.strokeRect(-sw / 2, -sh / 2, sw, sh);
          }
          g.restore();
        },
      });

      // Mech animated bipedal legs (swing around hip joint!)
      if (cfg.kind === 'mech' && fLeg && nLeg) {
        const isFar = x < spec.w / 2;
        const legSlice = isFar ? fLeg : nLeg;
        const stride = playing ? Math.sin(clock * 6 + (isFar ? 0 : Math.PI)) * 0.28 : 0;
        const hipZ = wz + (isFar ? 1 : -1) * explode * 22;
        items.push({
          wz: hipZ,
          order: 100 + x,
          draw: () => {
            const hipY = 22 * unit;
            const p = project(carX, hipY, hipZ);
            const sw = bodyW * p.scale,
              sh = bodyH * p.scale;
            g.save();
            g.imageSmoothingEnabled = false;
            g.translate(p.sx, p.sy);
            g.rotate(stride);
            // Draw leg anchored at hip (z=22 from bottom -> row = height - 22 from top)
            const hipOffsetY = (spec.height - 22) * unit * p.scale;
            g.drawImage(legSlice, -sw / 2, -hipOffsetY, sw, sh);
            if (highlightParts && (x === 2 || x === spec.w - 3)) {
              g.strokeStyle = '#6fe3d099';
              g.lineWidth = 1;
              g.strokeRect(-sw / 2, -hipOffsetY, sw, sh);
            }
            g.restore();
          },
        });
      }
    }

    // Near-side wheels (-Z)
    pushWheelSet(-1, -(spec.w * 0.5 - 2.1) * sliceStep, 200);

    // Painter's sort: farthest wz (+Z) first, nearest (-Z) last
    items.sort((a, b) => (b.wz !== a.wz ? b.wz - a.wz : a.order - b.order));
    for (const it of items) it.draw();

    // Subtle viewport angle indicator (Left = Front visible | Center = Side | Right = Rear visible)
    const zoneLabel =
      carX < -35
        ? '屏幕左侧 · 透视露出车头厚度'
        : carX > 35
          ? '屏幕右侧 · 透视露出车尾厚度'
          : '屏幕中央 · 标准横版侧面';
    g.fillStyle = '#101822cc';
    g.fillRect(10, 10, 290, 26);
    g.fillStyle = '#ffd9a8';
    g.font = '12px system-ui, "PingFang SC", sans-serif';
    g.fillText(`${spec.label} · ${zoneLabel}`, 18, 27);
  }

  function refresh(nextAsset: CarAsset, nextSpec: VehicleSpec) {
    bundle = buildSideBundle(nextAsset, nextSpec);
    updateStrip();
  }

  function enable(value: boolean) {
    enabled = value;
    if (!value) keys.clear();
  }

  updateStrip();
  syncButtons();
  return { draw, refresh, enable };
}
