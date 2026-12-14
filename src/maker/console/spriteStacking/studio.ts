import type { CarAsset } from './car.js';

/** The scan, contact sheet and turntable sample the same native RGBA layers. */
export function makeStudio(canvas: HTMLCanvasElement, asset: CarAsset) {
  const g = canvas.getContext('2d')!;
  const input = (name: string) => document.querySelector<HTMLInputElement>(name)!;
  const timeline = input('#timeline'),
    rotation = input('#rotation'),
    spacing = input('#spacing');
  const film = document.querySelector<HTMLElement>('#film')!;
  const frames = document.querySelector<HTMLElement>('#frames')!;
  const detailCanvas = document.querySelector<HTMLCanvasElement>('#selected-layer')!;
  const detail = detailCanvas.getContext('2d')!;
  const detailLabel = document.querySelector<HTMLElement>('#layer-number')!;
  const play = document.querySelector<HTMLButtonElement>('#play')!;
  const duration = Number(timeline.max);
  let time = 0,
    selected = -1,
    inspect = false;
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = (v: number) => {
    v = Math.max(0, Math.min(1, v));
    return v * v * (3 - 2 * v);
  };
  const mix = (a: number, b: number, v: number) => a + (b - a) * v;
  function select(z: number) {
    if (selected === z) return;
    selected = z;
    Array.from(frames.children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === z)));
    const { w, length } = asset.spec;
    detail.clearRect(0, 0, detailCanvas.width, detailCanvas.height);
    detail.drawImage(asset.atlas, z * w, 0, w, length, 0, 0, w, length);
    detailLabel.textContent = z + 1 + ' / ' + asset.layers.length;
  }
  function layout() {
    const count = asset.layers.length,
      wide = count <= 15,
      { w, length } = asset.spec;
    const foot = Math.hypot(w, length);
    const gridCols = count <= 15 ? 5 : count <= 24 ? 6 : 8;
    const gridRows = Math.ceil(count / gridCols);
    const stripCols = Math.min(count, 15);
    const stripRows = Math.ceil(count / stripCols);
    const maxScaleByFoot = 158 / Math.max(36, foot);
    const maxScaleByHeight = count > 26 ? 3.2 : 3.7;
    const turnScale = Math.min(maxScaleByHeight, maxScaleByFoot);
    const turnStep = Math.min(3.65, 132 / Math.max(15, count));
    return {
      count,
      tall: count > 15,
      stripCols,
      stripRows,
      stripStep: (canvas.width - 64) / Math.max(1, stripCols),
      gridCols,
      cellW: (canvas.width - 70) / gridCols,
      cellH: Math.min(78, (canvas.height - 34) / Math.max(1, gridRows)),
      gridX: 48,
      gridY: wide ? 44 : 20,
      openScale: wide ? 1.42 : count > 28 ? 0.78 : 0.96,
      turnScale,
      turnStep,
    };
  }
  function guide(t: number, z: number, opacity: number) {
    // Each front/side/back row shares a height; the top view constrains the entire footprint.
    const labels = ['顶视', '侧视', '正视', '后视'],
      count = asset.layers.length;
    const boxes = asset.boxes,
      { height } = asset.spec,
      total = boxes.reduce((s, b) => s + b[2], 0),
      maxH = Math.max(...boxes.map((b) => b[3])),
      k = Math.min(2.5, (canvas.width - 60) / total, (count > 15 ? 84 : 112) / maxH),
      gap = 12,
      center = count > 15 ? 62 : 78,
      band = count > 15 ? 88 : 114;
    let left = (canvas.width - (total * k + gap * 3)) / 2;
    g.save();
    g.globalAlpha = opacity;
    g.textAlign = 'center';
    boxes.forEach(([sx, sy, bw, bh], i) => {
      const cx = left + (bw * k) / 2,
        top = center - (bh * k) / 2;
      g.fillStyle = '#192c32';
      g.fillRect(left, 19, bw * k, band);
      g.drawImage(asset.sheet, sx, sy, bw, bh, cx - (bw * k) / 2, top, bw * k, bh * k);
      if (i && t > 0.35) {
        g.fillStyle = '#ffe2a4';
        g.fillRect(cx - (bw * k) / 2 - 3, top + (height - 1 - z) * k, bw * k + 6, 1.8);
      }
      g.font = '11px system-ui';
      g.fillStyle = '#c2c6b9';
      g.fillText(labels[i], cx, count > 15 ? 116 : 148);
      left += bw * k + gap;
    });
    g.restore();
  }
  function draw(dt: number) {
    if (playing) {
      time = (time + dt) % duration;
    }
    const L = layout(),
      { count } = L,
      { w, length } = asset.spec;
    const t = time,
      scan = ease((t - 0.5) / 3.5),
      activeLayer = Math.min(count - 1, Math.floor(scan * count));
    const open = ease((t - 4.15) / 1.65),
      assemble = ease((t - 6.25) / 4.4);
    const orbit = ease((t - 11.2) / 6.8),
      angle = ((Number(rotation.value) + orbit * 360) * Math.PI) / 180;
    const extra = Number(spacing.value),
      cx = canvas.width / 2,
      baseY = (count > 26 ? 210 : 178) + extra * 5;
    timeline.value = String(t);
    play.textContent = playing ? '暂停' : '播放';
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.imageSmoothingEnabled = false;
    g.save();
    g.strokeStyle = '#31454a';
    g.globalAlpha = 0.8;
    for (let i = -9; i <= 9; i++) {
      for (const d of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + i * 40 - 200 * d, 110);
        g.lineTo(cx + i * 40 + 200 * d, 270);
        g.stroke();
      }
    }
    g.restore();
    if (open < 1) guide(t, activeLayer, 1 - open);
    for (let z = 0; z < count; z++) {
      const reveal = ease((scan * (count + 0.9) - z) / 0.85);
      if (reveal === 0) continue;
      const slotX = 32 + (z % L.stripCols) * L.stripStep,
        slotY = 198 - (L.stripRows - 1) * 30 + Math.floor(z / L.stripCols) * 30,
        gx = L.gridX + (z % L.gridCols) * L.cellW,
        gy = L.gridY + Math.floor(z / L.gridCols) * L.cellH;
      const flight = ease(assemble * 1.65 - z * (0.044 * (15 / count)));
      const startX = mix(slotX, gx, open),
        startY = mix(slotY, gy, open);
      const x = mix(startX, cx, flight),
        y = mix(startY, baseY - z * (L.turnStep + extra), flight) - Math.sin(flight * Math.PI) * 34;
      const scale = mix(mix(0.92, L.openScale, open), L.turnScale, flight);
      g.save();
      g.translate(x, y - (1 - reveal) * 9);
      g.scale(scale, scale * (1 - 0.25 * flight));
      g.rotate(angle * flight);
      g.globalAlpha = reveal * (inspect && z !== selected ? 0.16 : 1);
      g.drawImage(asset.atlas, z * w, 0, w, length, -w / 2, -length / 2, w, length);
      g.restore();
    }
    if (t < 4.25) {
      const x = 31.5 + (activeLayer % L.stripCols) * L.stripStep;
      g.fillStyle = '#f2b78c';
      g.fillRect(x - 10, 217, 20, 2);
      g.font = '11px monospace';
      g.textAlign = 'center';
      g.fillText(
        String(activeLayer + 1).padStart(2, '0') + ' / ' + count,
        250,
        L.stripRows > 1 ? 241 : 245
      );
    }
    const stage = inspect
      ? '逐层检查'
      : t < 4.15
        ? '四视图 · 按高度取片'
        : t < 6.25
          ? count + ' 层透明切片'
          : t < 11.2
            ? '底层到顶层 · 逐层合拢'
            : '完整车身 · 360° 转台';
    if (film.textContent !== stage) film.textContent = stage;
    if (!inspect)
      select(t < 4.15 ? activeLayer : t < 6.25 ? count - 1 : Math.round(assemble * (count - 1)));
  }
  function refresh(next: CarAsset) {
    asset = next;
    time = 0;
    inspect = false;
    selected = -1;
    playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    spacing.value = '0';
    detailCanvas.width = asset.spec.w;
    detailCanvas.height = asset.spec.length;
    frames.replaceChildren();
    asset.layers.forEach((cell, i) => {
      const b = document.createElement('button');
      b.setAttribute('aria-label', '检查第 ' + (i + 1) + ' 层');
      b.append(cell);
      b.onclick = () => {
        playing = false;
        inspect = true;
        time = 11.2;
        select(i);
        draw(0);
      };
      frames.append(b);
    });
    draw(0);
  }
  play.onclick = () => {
    if (time >= duration) time = 0;
    inspect = false;
    playing = !playing;
    draw(0);
  };
  document.querySelector<HTMLButtonElement>('#replay')!.onclick = () => {
    time = 0;
    inspect = false;
    playing = true;
    spacing.value = '0';
    draw(0);
  };
  timeline.oninput = () => {
    playing = false;
    inspect = false;
    time = +timeline.value;
    draw(0);
  };
  rotation.oninput = spacing.oninput = () => {
    playing = false;
    inspect = false;
    time = 11.2;
    draw(0);
  };
  refresh(asset);
  return { draw, refresh };
}
