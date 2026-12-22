export const snowSource = `"use strict";
function createSnow(canvas) {
  const context = canvas.getContext("2d"),
    reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const levels = new Map(),
    caps = el("caps"),
    flakes = [],
    powder = [],
    samples = new Float32Array(600);
  let light = false,
    latest,
    dirty = false,
    geometryChanged = true,
    capPaints = 0,
    width = 0,
    height = 0,
    edges = [],
    enabled = true,
    paused = false,
    gesture = null,
    intersecting = true,
    frame = 0,
    timer = 0,
    previous = 0,
    quality = 0,
    badSince = 0,
    healthySince = 0,
    activeAt = performance.now(),
    calmAt = 0,
    elapsed = 0,
    count = 0,
    draws = 0,
    bursts = 0,
    hits = 0,
    callbacks = 0;
  const random = Math.random;
  const village = createVillage();
  let wind = 0,
    windAt = 0,
    panAt = 0,
    zoomAt = 0,
    viewAt = 0;
  let storm = null,
    retreat = null,
    cooldown = 0,
    strikes = 0;
  const visible = () =>
    enabled &&
    !document.hidden &&
    intersecting &&
    width > 0 &&
    height > 0;
  const still = () => reduced.matches;
  const running = () =>
    visible() && !still() && !paused && gesture !== "wire" && gesture !== "box";
  function cancel() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = timer = previous = badSince = healthySince = 0;
  }
  function makeFlake(full) {
    const depth = random();
    return {
      x: random() * width,
      y: full ? random() * height : -6,
      phase: random() * 6.28,
      speed: 17 + depth * 39,
      size: 0.65 + depth * 1.65,
      depth,
    };
  }
  function allocate() {
    const scale = Math.min(
      1.25,
      devicePixelRatio,
      Math.sqrt(980000 / (width * height)),
    );
    const pixels = Math.floor(width * scale),
      rows = Math.floor(height * scale);
    if (canvas.width === pixels && canvas.height === rows) return;
    canvas.width = pixels;
    canvas.height = rows;
    context.setTransform(pixels / width, 0, 0, rows / height, 0, 0);
    flakes.length = 0;
    const target = Math.min(
      76,
      Math.max(24, Math.round((width * height) / 14500)),
    );
    while (flakes.length < target) flakes.push(makeFlake(true));
  }
  const bow = el("rainbow"),
    bowInk = bow.getContext("2d");
  let tracks = [],
    prism = -1,
    skyRequest = 0,
    skyOrigin = 0,
    bowPaints = 0,
    calmPaints = 0,
    skyCost = 0;
  function paintDay(seconds) {
    const start = performance.now();
    const band = Math.round(Math.max(225, Math.min(310, height * 0.385)));
    const scale = Math.min(
      devicePixelRatio,
      2,
      Math.sqrt(1450000 / (width * band)),
    );
    const pixels = Math.round(width * scale),
      rows = Math.round(band * scale);
    if (bow.width !== pixels || bow.height !== rows) {
      bow.width = pixels;
      bow.height = rows;
      bow.style.height = band + "px";
    }
    bowInk.setTransform(pixels / width, 0, 0, rows / band, 0, 0);
    bowInk.clearRect(0, 0, width, band);
    paintDaySky(bowInk, width, band, seconds);
    bow.hidden = false;
    if (seconds < 0) calmPaints++;
    else bowPaints++;
    skyCost += performance.now() - start;
  }
  function freezeSky() {
    cancelAnimationFrame(skyRequest);
    skyRequest = 0;
  }
  function resumeSky() {
    if (prism < 0 || skyRequest || !running()) return;
    skyOrigin = performance.now() - prism * 1000;
    skyRequest = requestAnimationFrame(skyFrame);
  }
  function endBow() {
    if (prism < 0) return;
    freezeSky();
    prism = -1;
    paintDaySky._buf = null;
    bow.hidden = true;
  }
  function startBow() {
    if (!flags.rainbow || !light || !running()) return;
    bow.style.removeProperty("transform");
    prism = 0;
    resumeSky();
    village.cheer();
  }
  function skyFrame(now) {
    skyRequest = 0;
    if (!running() || prism < 0) return;
    const seconds = (now - skyOrigin) / 1000;
    if (seconds >= 5.5) {
      endBow();
      paintDay(-1);
      return;
    }
    skyRequest = requestAnimationFrame(skyFrame);
    if (seconds <= prism || (seconds > 2.5 && seconds - prism < 0.031)) return;
    prism = seconds;
    paintDay(seconds);
  }

  function sync() {
    if (!visible() || still()) {
      village.stopReaction();
      wind = windAt = 0;
      endBow();
      village.cancelRide();
    }
    if (!running()) {
      freezeSky();
      clearRetreat();
    }
    if (storm && !running()) dismiss();
    if (!visible() || !light) {
      bow.hidden = true;
      if (bow.width) bow.width = 0;
    }
    cancel();
    powder.length = 0;
    if (!visible()) {
      caps.replaceChildren();
      edges = [];
      canvas.width = canvas.height = 0;
      flakes.length = 0;
      return;
    }
    allocate();
    rebuild();
    draw(0);
    resumeSky();
    if (running()) request();
  }
  function request() {
    clearTimeout(timer);
    timer = 0;
    if (!frame && (running() || (dirty && visible())))
      frame = requestAnimationFrame(tick);
  }
  const idle = (now) => now - activeAt >= 24000;
  function tick(now) {
    frame = 0;
    callbacks++;
    if (!visible()) return;
    if (!dirty && idle(now) && !actor) {
      clearRetreat();
      dismiss();
      if (prism >= 0) {
        endBow();
        paintDay(-1);
      }
      previous = 0;
      return;
    }
    const start = performance.now();
    if (!running()) {
      if (still()) sync();
      else {
        if (dirty) rebuild();
        draw(0);
      }
      return;
    }
    const budget =
      storm || retreat
        ? 1000 / 30
        : actor
          ? 1000 / 24
          : quality === 2 || (latest?.nodes.length >= 120 && !powder.length)
          ? 150
          : quality === 1
            ? 100
            : powder.length
              ? 1000 / 45
              : now - activeAt > 10000
                ? 1000 / 8
                : 1000 / 24;
    const gap = previous ? now - previous : budget;
    if (gap < budget - 2) {
      timer = setTimeout(request, Math.max(0, budget - gap - 12));
      return;
    }
    if (dirty) rebuild();
    previous = now;
    draw(Math.min(gap, 160) / 1000);
    const cost = performance.now() - start;
    samples[count++ % samples.length] = cost;
    const overloaded = cost > (quality ? 9 : 2) || gap > budget * 2.2;
    const healthy = cost < (quality === 2 ? 6 : 1.6) && gap < budget * 1.6;
    badSince = quality < 2 && overloaded ? badSince || now : 0;
    healthySince = quality && healthy ? healthySince || now : 0;
    if (badSince && now - badSince >= 2000) {
      quality++;
      badSince = 0;
    } else if (healthySince && now - healthySince >= 2400) {
      quality--;
      healthySince = 0;
    }
    timer = setTimeout(request, Math.max(0, budget - 6 - cost));
  }
  function drift(flake, dt) {
    const before = flake.y;
    if (wind) flake.x += wind * dt * (0.4 + flake.depth);
    flake.x +=
      dt *
      (5 +
        Math.sin(elapsed * 0.65 + flake.phase) * 12 +
        Math.cos(elapsed * 1.7 + flake.phase) * 4);
    flake.y += dt * flake.speed;
    if (
      !gesture &&
      performance.now() > calmAt &&
      flake.depth > 0.36 &&
      !quality
    ) {
      for (const edge of edges) {
        if (
          edge.masks.some(
            (mask) => flake.x >= mask.left && flake.x <= mask.right,
          ) ||
          before > edge.y ||
          flake.y <= edge.y ||
          flake.x < edge.x ||
          flake.x > edge.x + edge.w
        )
          continue;
        const index = Math.floor(
          ((flake.x - edge.x) / edge.w) * edge.levels.length,
        );
        if (index < edge.levels.length) {
          hits++;
          edge.changed = true;
          edge.levels[index] = Math.min(7, edge.levels[index] + 1.8);
        }
        flake.y = height + 10;
        break;
      }
    }
    if (flake.y > height + 4 || flake.x > width + 5 || flake.x < -5) {
      flake.y = -4;
      flake.x = random() * width;
    }
  }
  function cap(edge, dt) {
    if (!edge.changed && edge.light === light) return;
    capPaints++;
    edge.light = light;
    const context = edge.strip.getContext("2d");
    context.setTransform(
      edge.strip.width / (edge.w + 12),
      0,
      0,
      edge.strip.height / 12,
      0,
      0,
    );
    context.clearRect(0, 0, edge.w + 12, 12);
    let recovering = false;
    const values = edge.levels,
      span = edge.w / (values.length - 1);
    context.beginPath();
    context.moveTo(6, 10);
    for (let index = 0; index < values.length; index++) {
      const distance = Math.min(index, values.length - index - 1);
      const depth = values[index] * Math.min(1, distance * 0.62);
      const top = 9 - depth;
      const pos = 6 + span * index;
      context.quadraticCurveTo(pos - span * 0.4, top, pos, top + 0.4);
      const difference = edge.base[index] - values[index];
      if (Math.abs(difference) > 0.025) {
        recovering = true;
        if (dt && !gesture) values[index] += difference * dt * 0.27;
      } else if (dt) values[index] = edge.base[index];
    }
    context.lineTo(6 + edge.w, 10);
    context.closePath();
    if (light) {
      context.strokeStyle = "#a6c3db";
      context.lineWidth = 1.5;
      context.stroke();
    }
    context.fillStyle = light ? "#fff" : "#dceefa";
    context.fill();
    context.fillStyle = "#9db9d4";
    context.fillRect(8, 8.5, edge.w - 4, 1.4);
    for (const mask of edge.masks)
      context.clearRect(mask.left - edge.x + 6, 0, mask.right - mask.left, 12);
    edge.changed = recovering;
  }
  function draw(dt) {
    draws++;
    elapsed += dt;
    if (preview?.task) {
      drawSignals(performance.now());
      village.pose();
      return;
    }
    if (light && bow.hidden && prism < 0) paintDay(-1);
    if (retreat && !retreat.shrink(dt)) clearRetreat();
    if (storm) storm.frame(dt);
    if (wind) {
      wind *= Math.exp(-dt * 5.6);
      if (Math.abs(wind) < 5) wind = 0;
    }
    if (routes.length && flags.flow && running()) drawSignals(performance.now());
    village.step(dt);
    context.clearRect(0, 0, width, height);
    if (!still() && !paused && gesture !== "wire" && gesture !== "box") {
      context.fillStyle = light ? "#7798b5" : "#e3f5ff";
      for (let index = 0; index < flakes.length; index += 1 << quality) {
        const flake = flakes[index];
        drift(flake, dt);
        if (storm) flake.x += storm.wind * dt * (0.4 + flake.depth);
        context.globalAlpha = 0.28 + flake.depth * 0.53;
        context.beginPath();
        context.arc(flake.x, flake.y, flake.size, 0, Math.PI * 2);
        context.fill();
      }
      for (let index = powder.length - 1; index >= 0; index--) {
        const part = powder[index];
        part.life -= dt;
        if (part.life <= 0) {
          powder.splice(index, 1);
          continue;
        }
        part.x += dt * part.vx;
        part.vx *= Math.exp(-1.8 * dt);
        part.vy += 560 * dt;
        part.y += dt * part.vy;
        context.globalAlpha = Math.min(1, part.life * 4);
        context.beginPath();
        context.ellipse(
          part.x,
          part.y,
          part.size * 1.45,
          part.size,
          part.life * 5,
          0,
          Math.PI * 2,
        );
        context.fill();
      }
    }
    context.globalAlpha = 1;
    if (dt) village.drawPush();
    for (const edge of edges) cap(edge, dt);
  }
  function layout(nodes, view, camera) {
    const now = performance.now(),
      before = latest?.view;
    if (before && camera && running()) {
      if (view.k !== before.k) {
        zoomAt = now;
        wind = windAt = 0;
      } else if (flags.wind && now - zoomAt > 100 && view.x !== before.x) {
        const speed = ((view.x - before.x) * 1000) / Math.max(16, Math.min(80, now - viewAt));
        if (Math.abs(speed) > 580 && Math.abs(speed) < 24000) {
          if (now - panAt < 155) {
            wind = Math.max(-520, Math.min(520, -speed * 0.36));
            windAt = now;
          }
          panAt = now;
        }
      }
    }
    viewAt = now;
    latest = { nodes, view };
    village.followLanding();
    if (storm && !nodes.includes(storm.node)) dismiss();
    if (!camera) geometryChanged = true;
    dirty = true;
    if (!visible()) return;
    if (!camera && gesture === "move") {
      for (const edge of edges) positionStrip(edge.strip, edge.node, view.k);
    }
    activeAt = performance.now();
    if (camera) {
      calmAt = activeAt + 180;
    }
    village.follow();
    if (!timer || !running()) request();
  }
  function positionStrip(strip, node, scale) {
    strip.style.transform =
      "translate(" +
      node.x +
      "px," +
      node.y +
      "px) scaleY(" +
      1 / scale +
      ") translateY(-9px)";
  }
  function rebuild() {
    if (!latest) return;
    const { nodes, view } = latest;
    dirty = false;
    if (geometryChanged) {
      const present = new Set(nodes.map((node) => node.id));
      for (const id of levels.keys()) if (!present.has(id)) levels.delete(id);
    }
    const previousEdges = new Map(edges.map((edge) => [edge.id, edge]));
    edges = [];
    if (view.k >= 0.44) {
      for (const node of nodes) {
        const left = node.x * view.k + view.x,
          top = node.y * view.k + view.y,
          span = node.w * view.k;
        if (
          top < 0 ||
          top > height + 8 ||
          left > width ||
          left + span < 0 ||
          edges.length >= 32
        )
          continue;
        const prior = previousEdges.get(node.id);
        previousEdges.delete(node.id);
        const reuse = prior && !geometryChanged && prior.scale === view.k;
        const masks = reuse ? prior.masks : [];
        if (reuse) {
          const shift = left + 6 - prior.x;
          for (const mask of masks) {
            mask.left += shift;
            mask.right += shift;
          }
        } else
          for (const other of nodes) {
            if (
              other === node ||
              other.x + other.w <= node.x ||
              other.x >= node.x + node.w ||
              other.y >= node.y ||
              other.y + other.h < node.y - 8 / view.k
            )
              continue;
            masks.push({
              left: other.x * view.k + view.x,
              right: (other.x + other.w) * view.k + view.x,
            });
          }
        if (levels.get(node.id)?.base.length !== Math.ceil(node.w / 5)) {
          const base = Array.from(
            { length: Math.ceil(node.w / 5) },
            (_, index) =>
              Math.max(
                0.1,
                3.6 +
                  Math.sin(index * 0.34 + String(node.id).charCodeAt(0)) * 1.9 +
                  Math.sin(index * 0.8) * 0.82 +
                  random() * 1.65,
              ),
          );
          levels.set(node.id, { base, levels: [...base] });
        }
        const strip = prior?.strip ?? document.createElement("canvas");
        if (!prior || prior.strip.style.width !== node.w+"px") {
          strip.width = Math.ceil(node.w * 1.5);
          strip.height = 18;
          strip.style.width = node.w + "px";
          caps.append(strip);
        }
        if (!reuse) positionStrip(strip, node, view.k);
        edges.push({
          node,
          strip,
          scale: view.k,
          changed: !reuse || prior.changed,
          light: prior?.light,
          masks,
          id: node.id,
          x: left + 6,
          y: top,
          w: span - 12,
          ...levels.get(node.id),
        });
      }
    }
    for (const edge of previousEdges.values()) edge.strip.remove();
    geometryChanged = false;
    edges.sort((first, second) => first.y - second.y);
  }
  function shed(id, vx, vy) {
    if (!running()) return;
    if (dirty) rebuild();
    const speed = Math.hypot(vx, vy),
      edge = edges.find((item) => item.id === id);
    if (!edge || !running() || speed < 240) return;
    const sign = vx / speed;
    const strength = Math.min(1, speed / 750);
    let amount = 0;
    for (let index = 0; index < edge.levels.length; index++) {
      const ratio = index / (edge.levels.length - 1);
      if (
        (sign > 0 ? ratio : 1 - ratio) > 0.44 - 0.34 * strength &&
        edge.levels[index] > 0.45
      ) {
        edge.levels[index] *= 0.12;
        amount++;
      }
    }
    if (!amount) return;
    edge.changed = true;
    bursts++;
    activeAt = performance.now();
    for (
      let index = 0;
      index < Math.min(quality ? 12 : 34, amount + 6);
      index++
    ) {
      const ratio = 0.46 + random() * 0.54;
      powder.push({
        x: edge.x + edge.w * (sign > 0 ? ratio : 1 - ratio),
        y: edge.y - 4,
        vx:
          sign * (130 + random() * 270) * (0.75 + strength) +
          random() * 55 -
          27,
        vy: -94 - random() * 136 + Math.max(-65, Math.min(44, vy * 0.16)),
        size: 1.2 + random() * 2.7,
        life: 0.55 + random() * 0.32,
      });
    }
    if (powder.length > 60) powder.splice(0, powder.length - 60);
    cancel();
    request();
  }
  function clearRetreat() {
    retreat?.dispose();
    retreat = null;
  }
  function cancelCharge() {
    if (!storm) return;
    if (!running() || storm.since >= 0 || !storm.pose()) {
      dismiss();
      return;
    }
    const armed = storm.armed;
    retreat = storm;
    storm = null;
    retreat.withdraw();
    if (armed) village.resume();
    request();
  }
  function dismiss() {
    clearRetreat();
    if (!storm) return;
    if (storm.since >= 0)
      cooldown = Math.max(cooldown, performance.now() + 1200);
    const armed = storm.armed;
    storm.dispose();
    storm = null;
    if (armed) village.resume();
  }
  function createStorm(node) {
    const board = canvas.parentNode,
      layer = document.createElement("canvas");
    const scale = Math.min(1.5, devicePixelRatio);
    layer.id = "storm";
    layer.setAttribute("aria-hidden", "true");
    layer.width = 730 * scale;
    layer.height = 410 * scale;
    const brush = layer.getContext("2d");
    brush.setTransform(scale, 0, 0, scale, 365 * scale, 238 * scale);
    board.append(layer);
    let legs = 0,
      age = 0,
      waiting = 0,
      since = -1,
      released = false,
      struck = false,
      wind = 0,
      cloudX,
      cloudY,
      hitX,
      hitY;
    const path = (points, color, weight) => {
      brush.beginPath();
      for (const [left, top] of points) brush.lineTo(left, top);
      brush.strokeStyle = color;
      brush.lineWidth = weight;
      brush.stroke();
    };
    function glow(left, top, radius, color) {
      const gradient = brush.createRadialGradient(
        left,
        top,
        0,
        left,
        top,
        radius,
      );
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, color.slice(0, 7) + "00");
      brush.fillStyle = gradient;
      brush.fillRect(left - radius, top - radius, 2 * radius, 2 * radius);
    }
    const limit = (value) => Math.max(0, Math.min(1, value));
    const boltShape = [
      [0, 0],
      [0.06, 3],
      [0.09, -4],
      [0.2, -8],
      [0.25, -17],
      [0.32, -19],
      [0.34, -6],
      [0.39, -8],
      [0.44, 1],
      [0.54, 8],
      [0.57, 21],
      [0.64, 24],
      [0.66, 12],
      [0.7, 15],
      [0.77, 6],
      [0.84, 3],
      [0.86, -4],
      [0.94, -6],
      [1, 0],
    ];
    const forks = [
      [
        3,
        -1,
        [
          [6, 12],
          [15, 16],
          [14, 25],
          [25, 32],
          [34, 51],
        ],
      ],
      [
        5,
        1,
        [
          [12, 9],
          [19, 22],
          [25, 19],
          [33, 25],
          [46, 22],
          [65, 38],
        ],
      ],
      [
        9,
        -1,
        [
          [5, 9],
          [4, 15],
          [17, 19],
          [23, 26],
          [44, 25],
        ],
      ],
      [
        11,
        1,
        [
          [9, 10],
          [20, 13],
          [23, 26],
          [36, 28],
          [51, 45],
        ],
      ],
      [
        14,
        -1,
        [
          [10, 6],
          [21, 3],
          [27, 9],
          [44, 12],
        ],
      ],
    ];
    function ribbon(points, weight, color) {
      brush.beginPath();
      for (const sign of [1, -1]) {
        for (let step = 0; step < points.length; step++) {
          const index = sign > 0 ? step : points.length - 1 - step;
          const point = points[index],
            before = points[Math.max(index - 1, 0)],
            after = points[Math.min(index + 1, points.length - 1)];
          const dx = after[0] - before[0],
            dy = after[1] - before[1];
          const half =
            (sign *
              weight *
              (1 - index / (points.length - 0.75)) *
              (index % 3 === 1 ? 0.75 : 1)) /
            Math.max(1, Math.hypot(dx, dy));
          brush.lineTo(point[0] - dy * half, point[1] + dx * half);
        }
      }
      brush.fillStyle = color;
      brush.fill();
    }
    function lightning(left, top, pulse) {
      const distance = Math.max(1, Math.hypot(left, top));
      const sideX = -top / distance,
        sideY = left / distance;
      const leader = since < 0;
      const reveal = leader ? Math.min(0.84, limit((since + 0.43) * 3.6)) : 1;
      const points = [];
      for (const [progress, bend] of boltShape) {
        if (progress > reveal) break;
        points.push([
          left * (1 - progress) + sideX * bend,
          top * (1 - progress) + sideY * bend,
        ]);
      }
      if (points.length < 2) return;
      brush.save();
      brush.globalAlpha = leader ? 0.65 : limit((0.32 - since) * 6);
      brush.lineJoin = "round";
      for (const [root, side, steps] of forks) {
        if (root >= points.length) continue;
        const base = points[root],
          branch = [base];
        for (const [forward, across] of steps) {
          branch.push([
            base[0] + sideX * across * side + sideY * forward,
            base[1] + sideY * across * side - sideX * forward,
          ]);
        }
        ribbon(branch, leader ? 0.68 : 2.45, light ? "#5163b8" : "#6abaff");
        if (!leader) {
          ribbon(branch, 1.1, "#e9ffff");
          const joint = branch[3];
          ribbon(
            [
              joint,
              [joint[0] + side * 6, joint[1] + 11],
              [joint[0] + side * 16, joint[1] + 15],
              [joint[0] + side * 18, joint[1] + 23],
            ],
            0.9,
            light ? "#536ccc" : "#bcfaff",
          );
        }
      }
      if (!leader) {
        path(points, light ? "#3066c64a" : "#3a95ff40", 14 * pulse + 2);
        path(points, light ? "#3876c8" : "#5eaeff", 3.4 + pulse * 2);
        ribbon(points, 6 * pulse, "#88eeff");
      }
      path(points, leader && light ? "#4268b2" : "#d1fcff", leader ? 1 : 1.8);
      if (!leader) ribbon(points, 3.2, "#ffffff");
      else glow(...points.at(-1), 8, "#8deaffcc");
      brush.restore();
    }
    function lightEdge(start, end, pulse) {
      brush.save();
      brush.beginPath();
      brush.rect(start, -10, end - start, 80);
      brush.clip();
      const reflection = brush.createLinearGradient(0, -4, 0, 62);
      reflection.addColorStop(0, light ? "#2579efb5" : "#89ebffdb");
      reflection.addColorStop(1, "#449fff00");
      brush.globalAlpha = pulse;
      brush.fillStyle = reflection;
      brush.fillRect(start, -4, end - start, 66);
      brush.fillStyle = "#dcffff";
      brush.fillRect(start, -2, end - start, 3);
      brush.restore();
    }
    function aftermath(start, end, pulse) {
      if (since < 0.7) {
        const travel = 1 - (1 - limit(since / 0.54)) ** 2;
        for (const sign of [-1, 1]) {
          const reach = Math.min(285, sign === 1 ? end : -start);
          const front = travel * reach;
          brush.save();
          brush.scale(sign, 1);
          brush.globalAlpha = limit((0.7 - since) * 4);
          brush.translate(front, 0);
          const crest = 8 + 19 * Math.sin(Math.PI * travel);
          brush.beginPath();
          brush.moveTo(-Math.min(front, 65), 0);
          brush.quadraticCurveTo(-26, -3, -20, -crest * 0.63);
          brush.quadraticCurveTo(-5, -crest * 1.1, 9, -crest * 0.73);
          brush.quadraticCurveTo(-2, -crest * 0.63, 2, -crest * 0.3);
          brush.lineTo(10, 0);
          brush.closePath();
          brush.fillStyle = light ? "#88b7da" : "#85c8fa";
          brush.fill();
          brush.strokeStyle = light ? "#518abf" : "#dffaff";
          brush.lineWidth = 1.5;
          brush.stroke();
          ribbon(
            [
              [-36, -4],
              [-19, -crest * 0.7],
              [-9, -crest * 0.88],
              [7, -crest * 0.74],
            ],
            3,
            "#fff",
          );
          for (let index = 0; index < 12; index++) {
            const progress = (since * 1.7 + index * 0.382) % 1;
            const left = ((index % 3) - 1) * progress * 42 - 16;
            const top =
              -crest * 0.45 -
              4 * progress * (1 - progress) * (12 + index * 2.7);
            brush.fillStyle = index % 3 === 0 ? "#78bddf" : "#efffff";
            brush.fillRect(left, top, 2 + (index % 4), 2 + (index % 3));
          }
          brush.restore();
        }
      }
      brush.save();
      brush.globalAlpha = limit(1.9 - since);
      path(
        [
          [-15, 1],
          [-7, -1],
          [3, 1],
          [11, 0],
        ],
        light ? "#694c37" : "#100e19",
        3,
      );
      if (since < 0.95) {
        brush.globalAlpha = 1 - since;
        for (let index = 0; index < 9; index++) {
          const left = Math.sin(index * 7) * since * 92,
            top = since * (-66 - index * 9 + 80 * since);
          brush.fillStyle = index % 2 ? "#ffbe68" : "#ff904b";
          brush.fillRect(left, top, 2, 3);
        }
      }
      if (since > 0.21) {
        const plume = [];
        for (let index = 0; index < 18; index++) {
          const travel = index / 17;
          plume.push([
            Math.sin(travel * 9 - since * 4) * travel * 13 + travel * 12,
            -3 - travel * limit(since - 0.21) * 72,
          ]);
        }
        brush.globalAlpha = limit((1.9 - since) * 0.5);
        ribbon(plume, 2.5, light ? "#444557" : "#bdd4e3");
      }
      brush.restore();
      if (pulse > 0) {
        glow(0, -3, 72, light ? "#489cfe66" : "#82e9ffab");
        brush.save();
        brush.globalAlpha = pulse;
        for (const [dx, dy] of [
          [-61, -26],
          [-22, -38],
          [12, -42],
          [34, -18],
          [75, -11],
          [-88, -6],
          [29, -37],
        ]) {
          ribbon(
            [
              [0, 0],
              [dx * 0.39, dy * 0.46],
              [dx, dy],
            ],
            3.6,
            "#f2ffff",
          );
        }
        brush.scale(1, 0.22);
        glow(0, -8, 95, "#ffffff");
        brush.restore();
      }
    }
    let pose = null,
      lastPose,
      retreatTime = 0;
    function releaseSky() {
      board.classList.remove("charged", "blackout");
      board.style.removeProperty("--aurora");
    }
    function frame(dt) {
      age += dt;
      waiting += dt;
      if (released) since += dt;
      if (legs < 6 && waiting > 0.55) {
        cancelCharge();
        return;
      }
      if (since > 2.08) {
        const cleared = struck && since > 2.08;
        dismiss();
        if (cleared) startBow();
        return;
      }
      const view = latest.view;
      const left = node.x * view.k + view.x,
        span = node.w * view.k;
      hitX = Math.min(
        left + span - 8,
        width - 10,
        Math.max(left + span * 0.68, 10),
      );
      hitY = node.y * view.k + view.y;
      if (hitX < left + 6 || hitX < 0 || hitY < 0 || hitY > height) {
        if (released) dismiss();
        else layer.hidden = true;
        return;
      }
      layer.hidden = false;
      const side = hitX < width / 2 ? -1 : 1;
      const clearance = Math.min(122, width * 0.31);
      let target = hitX + side * (hitY < 162 ? 138 : 36);
      if (hitY < 262 && width > 630 && Math.abs(target - width / 2) < 244)
        target = width / 2 + side * 244;
      target = Math.max(clearance, Math.min(width - clearance, target));
      const altitude = Math.max(width <= 630 ? 108 : 49, hitY - 164);
      const follow = 1 - Math.exp(-dt * (released ? 9 : 6));
      cloudX =
        cloudX === undefined ? target : cloudX + (target - cloudX) * follow;
      cloudY =
        cloudY === undefined ? altitude : cloudY + (altitude - cloudY) * follow;
      const dx = Math.max(-246, Math.min(246, cloudX - hitX)),
        dy = Math.max(-176, Math.min(110, cloudY - hitY));

      wind = legs === 6 ? Math.max(0, 1 - Math.max(0, since) * 2) * 182 : 0;
      if (since >= 0 && !struck) {
        struck = true;
        strikes++;
        cooldown = performance.now() + 3300;
        const edge = edges.find((item) => item.id === node.id);
        if (edge) {
          edge.levels.fill(0);
          edge.changed = true;
        }
        board.classList.add("blackout");
      }
      if (since > 1.34) board.classList.remove("blackout");
      pose = {
        hitX,
        hitY,
        dx,
        dy,
        left,
        span,
        age,
        since,
        legs,
        struck,
        released,
      };
      renderBolt(pose);
    }
    function renderBolt({ dx, dy, left, span, fold = 0 }) {
      layer.style.opacity = fold ? 1 - fold * fold : "";
      layer.style.transform =
        "translate(" + (hitX - 365) + "px," + (hitY - 238) + "px)";
      brush.clearRect(-365, -238, 730, 410);
      const pulse = struck ? limit((0.37 - since) * 4) : 0;
      const charge = limit((legs - 1) / 5) * (1 - fold);
      const cloudSize =
        (0.63 + charge * 0.37) *
        limit(age * 6) *
        (1 - fold) *
        (1 - limit((since - 0.26) * 1.35) * 0.25);
      const originX = dx,
        originY = dy + Math.sin(age * 4) * 2;
      if (!struck && legs === 6 && fold < 0.5) {
        brush.save();
        brush.globalAlpha = 1 - fold * 2;
        brush.save();
        brush.scale(1, 0.27);
        glow(0, -10, 48, light ? "#2863ad96" : "#85efffaf");
        brush.restore();
        path(
          [
            [-20, -3],
            [-7, -4],
            [0, -12],
            [4, -5],
            [18, -5],
          ],
          light ? "#3561a5" : "#dcfeff",
          1.4,
        );
        brush.restore();
      }
      if (pulse > 0) lightEdge(left - hitX, left + span - hitX, pulse);
      if (released && since < 0.32)
        lightning(originX, originY + 28 * cloudSize, pulse);
      if (struck) aftermath(left - hitX, left + span - hitX, pulse);
      if (since < 1.06 && cloudSize > 0) {
        brush.save();
        brush.translate(originX, originY - Math.max(0, since) * 16);
        brush.scale(cloudSize, cloudSize);
        brush.globalAlpha = limit((1.06 - since) * 1.55);
        paintNimbus(
          brush,
          charge * (1 - limit(since * 2.6)),
          pulse,
          age - fold * Math.min(age, 0.48),
          light,
        );
        brush.restore();
      }
    }
    return {
      node,
      frame,
      pose: () => (layer.hidden ? null : pose),
      withdraw() {
        lastPose = pose;
        layer.id = "storm-retreat";
        releaseSky();
      },
      shrink(dt) {
        retreatTime += dt;
        const time = limit(retreatTime / (0.29 + lastPose.legs * 0.045));
        if (time === 1) return false;
        const fold = time * time * (3 - 2 * time);
        pose = {
          ...lastPose,
          fold,
          dy: lastPose.dy + 14 * fold,
          since: lastPose.released
            ? lastPose.since - retreatTime
            : lastPose.since,
        };
        this.retrace(pose);
        return true;
      },
      retrace(state) {
        ({ hitX, hitY, age, since, legs, struck, released } = state);
        renderBolt(state);
      },
      get armed() {
        return legs === 6;
      },
      get wind() {
        return wind;
      },
      get since() {
        return since;
      },
      get released() {
        return released;
      },
      charge(value) {
        legs = value;
        waiting = 0;
        board.classList.toggle("charged", legs === 6);
        if (!light) board.style.setProperty("--aurora", 1 - (legs - 1) * 0.152);
      },
      release() {
        released = true;
        since = -0.42;
      },
      dispose() {
        layer.remove();
        if (!lastPose) releaseSky();
      },
      stats: () => ({ legs, hitX, hitY, since, struck, released }),
    };
  }
  function createVillage() {
    const drifts = el("drifts"),
      ground = drifts.getContext("2d"),
      guest = el("guest"),
      porch = el("porch").getContext("2d"),
      smokeLayer = el("smoke"),
      modelSnow = el("snowman"),
      sky = el("sky"),
      lamps = el("lamps"),
      smoke = Array.from(root.querySelectorAll("#smoke i")),
      actions = ["idle", "thinking", "walking", "working", "done"],
      durations = [1.2, 1, 0.56, 0.64, 0.8],
      holes = [];
    let escapeRun,
      small,
      hidden,
      size,
      home,
      position,
      target,
      direction,
      row,
      age,
      job,
      repairing,
      built,
      bankDirty,
      speed,
      warmth,
      bank,
      paintedLight,
      lastEffect,
      carry,
      perch,
      buildStartedAt;
    const clamp = (left) =>
      Math.max(size / 2, Math.min(width - size / 2, left));

    let response = null,
      smokeClock = 0,
      lastPuff = 0;
    function stopReaction() {
      if (response) {
        response = null;
        guest.style.removeProperty("clip-path");
        delete guest.dataset.reaction;
      }
      if (!parcel.hidden) parcel.hidden = true;
    }
    function free() {
      return (
        running() &&
        !actor &&
        !trip &&
        !hidden &&
        !escapeRun &&
        !storm &&
        !holes.length &&
        job !== "home"
      );
    }
    function respond(kind, detail) {
      if (!free() || !flags[kind] || (response?.kind === "parcel" && kind !== "parcel")) return;
      stopReaction();
      response = { kind, start: performance.now(), from: position, detail };
      guest.dataset.reaction = kind;
      activeAt = response.start;
      request();
    }
    function delivery(action) {
      if (action === "cancel") {
        if (response?.kind === "parcel") stopReaction();
        return;
      }
      if (response?.kind !== "parcel") respond("parcel", action);
      else response.detail = action;
      if (action === "saved" && response?.kind === "parcel")
        response.deliveredAt = Math.max(0.94, (performance.now() - response.start) / 1000);
    }
    function selectBox(box) {
      if (!free()) return;
      if (box.hidden) {
        if (response?.kind === "freeze") {
          response.start = performance.now();
          response.detail = true;
          activeAt = response.start;
          request();
        }
        return;
      }
      const left = parseFloat(box.style.left),
        top = parseFloat(box.style.top),
        right = left + parseFloat(box.style.width),
        bottom = top + parseFloat(box.style.height);
      const middle = height - surface(position) - size * 0.36;
      if (position < left || position > right || middle < top || middle > bottom) {
        if (response?.kind === "freeze") stopReaction();
        return;
      }
      if (response?.kind === "freeze") return;
      let count = 0;
      for (const item of latest.nodes) {
        const { x, y, k } = latest.view;
        if (
          item.x * k + x < right &&
          (item.x + item.w) * k + x > left &&
          item.y * k + y < bottom &&
          (item.y + item.h) * k + y > top &&
          ++count === 2
        ) {
          respond("freeze", false);
          break;
        }
      }
    }
    function react() {
      if (!response || !free()) {
        stopReaction();
        return false;
      }
      const { kind, start, from, detail } = response,
        seconds = (performance.now() - start) / 1000;
      let left = from,
        lift = 0,
        turn = 0,
        pose = 1,
        mask = 0,
        face = direction,
        finish = false;
      if (kind === "freeze") {
        if (detail) {
          const slip = smooth((seconds - 0.19) / 0.57);
          face = from > width * 0.6 ? -1 : 1;
          left = clamp(from + face * size * slip);
          turn = face * slip * Math.PI * 2;
          finish = seconds > 0.78;
        }
      } else if (kind === "arrival") {
        face = detail < from ? -1 : 1;
        mask = 0.72 * (1 - smooth((seconds - 0.14) / 0.26));
        lift = 4 * Math.sin(3.14 * smooth((seconds - 0.17) / 0.38));
        turn = 0.18 * face;
        finish = seconds > 1.17;
      } else if (kind === "wind" || kind === "returning") {
        const back = kind === "returning",
          part = smooth((seconds - (back ? 0 : 0.14)) / (back ? 0.68 : 0.55));
        const target = back ? home : clamp(from + detail * size * 1.14);
        face = target < from ? -1 : 1;
        left = from + (target - from) * part;
        lift = Math.sin(Math.PI * part) * (back ? 33 : 10);
        pose = back ? 3 : 2;
        turn = (back ? 0.33 : 6.28) * face * part;
        finish = part === 1;
      } else if (kind === "parcel") {
        const door = small ? 63 : 102,
          walk = smooth(seconds / 0.88),
          push = detail === "saved" ? smooth((seconds - response.deliveredAt) / 0.47) : 0;
        left = from + (door + size * 0.68 - from) * walk - push * size * 0.24;
        face = -1;
        pose = walk < 1 ? 2 : 3;
        lift = 2 * Math.abs(Math.sin(seconds * 12));
        parcel.hidden = false;
        parcel.style.transform =
          "translate(" +
          Math.round(left - 8) +
          "px," +
          Math.round(-surface(left) - size * 0.87 - lift + walk * walk * size * 0.64) +
          "px) translateX(" +
          Math.round(-walk * 0.48 * size - 12 * push) +
          "px) scale(" +
          (1 - push) +
          ")";
        finish =
          detail === "carry" ? seconds > 8 : detail === "saved" ? push === 1 : seconds > 1.57;
        if (finish && detail === "carry") exporting = false;
      }
      if (finish) {
        stopReaction();
        position = clamp(left);
        job = null;
        change(0);
        return false;
      }
      const column = kind === "freeze" && !detail ? 0 : Math.floor(seconds * 9) % 8;
      guest.style.backgroundPosition = -column * size + "px " + -pose * size + "px";
      guest.style.clipPath = mask ? "inset(0 0 " + mask * 100 + "% 0)" : "";
      guest.style.transform =
        "translate(" +
        Math.round(left - size / 2) +
        "px," +
        Math.round(3 - surface(left) - lift + size * mask) +
        "px) rotate(" +
        turn +
        "rad) scale(" +
        face +
        ",1)";
      return true;
    }

    function change(next) {
      row = next;
      age = 0;
    }
    function reset() {
      stopReaction();wind=windAt=panAt=0;park();
      resetPorch();
      holes.length = 0;
      modelSnow.hidden = true;
      repairing = null;
      built = 0;
      bankDirty = true;
      bank = -1;
      position = home;
      job = null;
      direction = 1;
      warmth = 0;
      lastEffect = -1;
      carry = null;
      perch = null;
      buildStartedAt = 0;
      change(0);
    }
    function resize() {
      small = matchMedia("(max-width: 700px), (max-height: 560px)").matches;
      hidden = matchMedia("(max-height: 360px)").matches;
      size = small ? 38 : 50;
      home = clamp(small ? 155 : 232);
      const scale = Math.min(2, devicePixelRatio, 4096 / Math.max(1, width));
      drifts.width = Math.round(width * scale);
      drifts.height = Math.round(42 * scale);
      if (width > 0)
        ground.setTransform(
          drifts.width / width,
          0,
          0,
          drifts.height / 42,
          0,
          0,
        );
      reset();
    }
    function ridge(left, back = false) {
      const edge = Math.exp(-left / 155) + Math.exp((left - width) / 127);
      const wave =
        Math.sin(left * 0.037) +
        Math.sin(left * 0.018 + 2) +
        0.35 * Math.sin(left * 0.09);
      return (
        (small ? 0.8 : 1) *
        (back
          ? 15 + 14 * edge + 2.1 * wave
          : 10 + 7 * edge + 1.25 * wave + bank * 0.36)
      );
    }
    function surface(left, back = false) {
      let cut = 0,
        lip = 0;
      for (const hole of holes) {
        const delta = Math.abs(left - hole.left) / (22 + hole.depth * 0.43);
        if (delta > 1.42) continue;
        cut = Math.max(cut, hole.depth * Math.max(0, 1 - delta * delta) ** 2);
        lip = Math.max(
          lip,
          Math.max(0, 1 - Math.abs(delta - 1) * 2.5) *
            Math.min(3, hole.depth * 0.25),
        );
      }
      return Math.max(1, ridge(left, back) - cut + lip);
    }
    function drawBank() {
      ground.clearRect(0, 0, width, 42);
      for (const back of [true, false]) {
        const tint = ground.createLinearGradient(0, 16, 0, 42);
        tint.addColorStop(
          0,
          back ? (light ? "#dce9f3" : "#7291a9") : "#ffffff",
        );
        tint.addColorStop(
          1,
          back
            ? light
              ? "#8caec8"
              : "#38566d"
            : light
              ? "#d0e2ef"
              : "#99b9d6",
        );
        ground.beginPath();
        ground.moveTo(0, 44);
        for (let left = 0; left < width + 3; left += 3)
          ground.lineTo(left, 42 - surface(left, back));
        ground.lineTo(width + 3, 44);
        ground.closePath();
        ground.fillStyle = tint;
        ground.fill();
        ground.strokeStyle = back ? (light ? "#a3bdd2" : "#8dadc4") : "#edfaff";
        ground.stroke();
      }
    }
    function updateBank() {
      const stage = still() ? 12 : Math.min(12, Math.floor(elapsed / 1.5));
      const changed = bank !== stage || paintedLight !== light;
      if (!changed && !bankDirty) return;
      bank = stage;
      paintedLight = light;
      drawBank();
      bankDirty = false;
      if (changed && built) paintFriend();
    }
    function scoop(left) {
      const level = height - surface(left, true);
      let hole = holes.find((item) => Math.abs(item.left - left) <= 14);
      if (!hole) {
        hole = { left, depth: 0 };
        holes.push(hole);
      }
      hole.depth = Math.min(24, hole.depth + 10);
      hole.portion = Math.ceil(hole.depth / 3);
      bankDirty = true;
      const amount = quality ? 5 : 16;
      for (let index = 0; index < amount; index++) {
        const side = random() - 0.5;
        powder.push({
          x: left + side * 16,
          y: level,
          vx: side * 235,
          vy: -84 - random() * 125,
          size: 1 + random() * 2,
          life: 0.35 + random() * 0.42,
        });
      }
      if (powder.length > 60) powder.splice(0, powder.length - 60);
    }
    const buildEnd = 6.4;
    const progress = (value) => Math.max(0, Math.min(1, value));
    const ballLeft = () => home + size * (0.56 + 1.74 * progress(built / 2.45));
    const builderLeft = () =>
      ballLeft() - size * (0.56 + 0.18 * progress(built / 2.45));
    function paintFriend() {
      const center = Math.round(ballLeft());
      const bottom = Math.round(ridge(center)) - 2;
      modelSnow.style.transform =
        "translate(" +
        (center - 40) +
        "px," +
        -bottom +
        "px) scale(" +
        (small ? 0.76 : 1) +
        ")";
      modelSnow.hidden = false;
      const ink = modelSnow.getContext("2d");
      ink.clearRect(0, 0, 40, 32);
      function block(left, top, span, rows, color) {
        ink.fillStyle = color;
        ink.fillRect(20 + left, top, span, rows);
      }
      function ball(left, top, radius, turn) {
        for (let line = -radius; line <= radius; line++) {
          const half = Math.floor(
            Math.sqrt((radius + 0.32) ** 2 - line * line),
          );
          block(
            left - half,
            top + line,
            2 * half + 1,
            1,
            light ? "#6688a9" : "#7394b4",
          );
          if (Math.abs(line) === radius) continue;
          block(left - half + 1, top + line, 2 * half - 1, 1, "#b4cfe7");
          if (line < radius - 1)
            block(
              left - half + 1,
              top + line,
              2 * half - 2,
              1,
              line > radius * 0.38 ? "#d4e9f8" : "#f6fdff",
            );
        }
        block(
          left + Math.round(Math.sin(turn) * radius * 0.58) - 1,
          top - Math.round(Math.cos(turn) * radius * 0.58),
          2,
          1,
          "#c1dbed",
        );
      }
      const roll = progress(built / 2.45);
      const radius = Math.round(2 + 5 * roll);
      block(-radius - 1, 30, 2 * radius + 3, 1, "#7192b2");
      block(-radius + 1, 31, 2 * radius, 1, "#8baecb");
      ball(0, 30 - radius, radius, roll * 9);
      if (built < 2.46) return;
      const lift = progress((built - 3.2) / 0.75);
      const head = Math.round(1 + 4 * progress((built - 2.46) / 0.74));
      ball(
        Math.round(-12 * (1 - lift)),
        Math.round(
          30 - head - (17 - head) * lift - 5 * Math.sin(lift * Math.PI),
        ),
        head,
        lift * 4,
      );
      if (built >= 4.15) {
        for (const side of [-1, 1]) {
          block(side * 2, 12, 1, 2, "#263549");
          block(side * 3 - 1, 14, 2, 1, "#ffae9c");
        }
        block(-1, 14, 2, 1, "#cb642a");
        block(-3, 14, 3, 1, "#ff9d37");
        block(-1, 16, 2, 1, "#576077");
      }
      if (built >= 4.62) {
        for (const side of [-1, 1]) {
          for (let pixel = 0; pixel < 5; pixel++)
            block((7 + pixel) * side, 21 - pixel, 1, 2, "#80513c");
          block(side * 10 - 1, 19, 3, 1, "#80513c");
        }
        for (const top of [22, 25, 28]) block(-1, top, 2, 1, "#425878");
      }
      if (built >= 4.98) {
        const tail = Math.round(6 * progress((built - 4.98) / 0.45));
        block(-5, 17, 11, 3, "#a73441");
        block(-5, 17, 10, 2, "#f05a45");
        block(-4, 17, 3, 1, "#ffb16c");
        block(2, 18, 3, tail, "#c23741");
        block(2, 18, 2, tail, "#fa6646");
        if (tail >= 5) block(2, 16 + tail, 3, 1, "#ffde86");
      }
      if (built >= 5.64) {
        const top = Math.round(
          4 - 3 * Math.sin(progress((built - 5.64) / 0.43) * Math.PI),
        );
        block(-4, top, 8, 5, "#254361");
        block(-3, top - 1, 6, 1, "#3b6178");
        block(-3, top, 3, 3, "#416c80");
        block(-4, top + 3, 8, 1, "#f06a4a");
        block(-6, top + 4, 12, 1, "#192f4c");
        block(3, top + 1, 3, 1, "#52b390");
        block(3, top + 2, 1, 1, "#ffb551");
        block(-3, top - 1, 4, 1, "#c1dbed");
      }
    }
    function walk(to, reason) {
      target = clamp(to);
      const distance = target - position;
      direction = Math.sign(distance) || direction;
      speed = reason ? Math.max(185, Math.abs(distance) / 2.25) : 64;
      if (reason === "build") buildStartedAt = performance.now();
      else if (reason) buildStartedAt = 0;
      job = reason;
      change(2);
    }
    function repair() {
      const hole = (repairing = holes[0]);
      const margin = size * 0.68;
      const fromLeft =
        hole.left >= margin + size / 2 &&
        (position <= hole.left || hole.left > width - margin - size / 2);
      walk(hole.left + (fromLeft ? -margin : margin), "repair");
    }
    function backAway() {
      const facing = direction;
      walk(position - facing * size * 0.42, "inspect");
      direction = facing;
      speed = 70;
    }
    function landingAt(left, screenY) {
      if (!latest?.nodes?.length) return null;
      const view = latest.view,
        scale = view.k || 1,
        tolerance = Math.max(size * 0.34, carry.dy + 6);
      for (let index = latest.nodes.length - 1; index >= 0; index--) {
        const node = latest.nodes[index],
          cardLeft = node.x * scale + view.x,
          cardTop = node.y * scale + view.y,
          cardWidth = node.w * scale;
        if (
          cardWidth < 28 ||
          screenY < cardTop - tolerance ||
          screenY > cardTop + 12 ||
          left < cardLeft - size * 0.2 ||
          left > cardLeft + cardWidth + size * 0.2
        )
          continue;
        return {
          id: node.id,
          offset: Math.max(0, Math.min(1, (left - cardLeft) / cardWidth)),
        };
      }
      return null;
    }
    function crossedCard(nextX, nextFeet) {
      if (nextFeet >= carry.feet) return null;
      const { k, x, y } = latest.view;
      let nearest = height - 18, landing = null;
      const bar = carry.bar;
      if (bar && nextFeet <= bar.feet) {
        const fraction = progress((carry.feet - bar.feet) / (carry.feet - nextFeet));
        const left = carry.x + (nextX - carry.x) * fraction;
        if (left >= bar.left && left <= bar.right) {
          nearest = height - bar.feet - 3;
          landing = { bar: true, x: left, feet: bar.feet };
        }
      }
      for (const node of latest.nodes) {
        const top = node.y * k + y;
        if (top > nearest) continue;
        const feet = Math.max(18, height - top - 3);
        if (feet > carry.feet || feet < nextFeet) continue;
        const fraction = (carry.feet - feet) / (carry.feet - nextFeet),
          left = carry.x + (nextX - carry.x) * fraction,
          span = node.w * k,
          offset = left - (node.x * k + x);
        if (span < 28 || offset < 0 || offset > span) continue;
        nearest = top;
        landing = { id: node.id, offset: offset / span };
      }
      return landing;
    }
    function resolveLanding(landing) {
      if (landing?.bar) return landing;
      if (landing && latest?.nodes?.length) {
        const node = latest.nodes.find((item) => item.id === landing.id);
        if (node) {
          const scale = latest.view.k || 1,
            cardLeft = node.x * scale + latest.view.x,
            cardTop = node.y * scale + latest.view.y,
            cardWidth = node.w * scale;
          return {
            x: clamp(cardLeft + landing.offset * cardWidth),
            feet: Math.max(18, height - cardTop - 3),
          };
        }
      }
      return { x: home, feet: surface(home) - 3 };
    }
    function followLanding() {
      if (!perch && !carry?.land) return;
      const landing = perch || carry.land;
      if (!landing.bar && !latest?.nodes?.some((node) => node.id === landing.id)) {
        perch = null;
        if (carry) carry.land = null;
        if (!carry) {
          position = home;
          job = null;
          change(4);
        }
        return;
      }
      const point = resolveLanding(landing);
      if (perch) position = point.x;
      if (carry?.mode === "hold") {
        carry.x = point.x;
        carry.feet = point.feet;
      }
    }
    function finishCarry(point = resolveLanding(carry.land)) {
      const landing = carry.land;
      perch = null;
      if (landing && (landing.bar || latest?.nodes?.some((node) => node.id === landing.id))) {
        const drop = (carry.start?.feet ?? point.feet) - point.feet;
        const impact = 0.45 + 0.55 * progress(drop / 210);
        perch = { ...landing, landed: elapsed, impact, lift: 0 };
        if (impact && !quality && !still()) {
          for (let index = 0; index < 6 && powder.length < 60; index++) {
            const side = index % 2 ? 1 : -1;
            powder.push({
              x: point.x + side * size * 0.28,
              y: height - point.feet - 4,
              vx: side * (38 + random() * 58),
              vy: -44 - 54 * impact - random() * 24,
              size: 1 + random() * 1.4,
              life: 0.22 + 0.1 * impact,
            });
          }
        }
      }
      carry = null;
      position = point.x;
      job = null;
      warmth = 1;
      change(4);
    }
    function poseOnCard() {
      const point = resolveLanding(perch);
      const time = elapsed - perch.landed;
      const reacting = perch.impact && time < durations[4] && !still();
      const action = reacting ? 4 : 0;
      const beat = reacting ? time : Math.max(0, time - durations[4]) % 3.6;
      const column = beat < durations[action] && !still() ? Math.floor(beat / durations[action] * 8) : 0;
      let squash = 0;
      perch.lift = 0;
      if (reacting) {
        const first = progress((time - 0.08) / 0.32);
        const second = progress((time - 0.46) / 0.18);
        const arc = 4 * first * (1 - first) + 1.12 * second * (1 - second);
        const peak = Math.min(size * 0.42 * perch.impact, Math.max(0, height - point.feet - size));
        perch.lift = Math.round(arc * peak);
        squash = perch.impact * (0.17 * progress(1 - time / 0.09) +
          0.1 * progress(1 - Math.abs(time - 0.41) / 0.06) - 0.05 * arc);
      }
      position = point.x;
      guest.dataset.duty = "cling";
      guest.style.backgroundPosition = -column * size + "px " + -action * size + "px";
      guest.style.transform =
        "translate(" + Math.round(position - size / 2) + "px," +
        (-Math.round(point.feet) - perch.lift) + "px) scale(" +
        direction * (1 + squash * 0.6) + "," + (1 - squash) + ")";
    }
    function grabGuest(left, screenY, time) {
      if (hidden || trip || storm || escapeRun || carry || response) return false;
      const feet = perch ? resolveLanding(perch).feet + perch.lift : surface(position) - 3;
      const originLanding = perch;
      perch = null;
      carry = {
        mode: "hold",
        x: position,
        feet,
        dx: left - position,
        dy: height - screenY - feet,
        track: [{ x: left, y: screenY, time }],
        time: 0,
        start: null,
        land: null,
        originLanding,
      };
      job = null;
      change(1);
      return true;
    }
    function moveGuest(left, screenY, time) {
      if (!carry || carry.mode !== "hold") return false;
      carry.moved = true;
      const track = carry.track;
      while (track.length && time - track[0].time > 220) track.shift();
      track.push({ x: left, y: screenY, time });
      const nextX = clamp(left - carry.dx);
      const nextFeet = Math.max(
        18,
        Math.min(height - 18, height - screenY - carry.dy),
      );
      const landing = landingAt(nextX, screenY);
      carry.land = landing;
      if (landing) {
        const point = resolveLanding(landing);
        carry.x = point.x;
        carry.feet = point.feet;
      } else {
        carry.x = nextX;
        carry.feet = nextFeet;
      }
      return true;
    }
    function flickAtRelease(track, minSpeed, minDistance) {
      const end = track.at(-1);
      if (track.length < 3 || end.time - track.at(-2).time > 55) return null;
      const first = track[0],
        dx = end.x - first.x,
        dy = end.y - first.y,
        distance = Math.hypot(dx, dy);
      if (distance < minDistance || distance < minSpeed * (end.time - first.time))
        return null;
      const tail = track.findLast((point) => end.time - point.time >= 32) || first;
      const forward = ((end.x - tail.x) * dx + (end.y - tail.y) * dy) / distance;
      if (forward < minSpeed * Math.max(18, end.time - tail.time) * 0.72) return null;
      const speed = distance / Math.max(18, end.time - first.time);
      const power = 0.55 * progress((speed - 1.1) / 2.8) + 0.45 * progress((distance - 56) / 185);
      return { x: dx / distance, feet: -dy / distance, power };
    }
    function launchGuest(flick) {
      const across = flick.x > 0 ? width - carry.x : carry.x;
      const vertical = flick.feet > 0 ? height - carry.feet : carry.feet;
      const range = Math.min(
        (across + size * 1.3) / Math.abs(flick.x),
        (vertical + size * 1.3) / Math.abs(flick.feet),
      );
      const speed = Math.max(950, width * 0.85) * (1 + 0.85 * flick.power);
      const headroom = Math.max(0, height - carry.feet - size * 0.7);
      carry.range = range;
      carry.duration = Math.min(0.6, Math.max(0.18, range / speed));
      carry.arc = Math.min(headroom * 0.78, range * (0.09 + 0.22 * flick.power),
        size * (0.7 + 2.1 * flick.power)) * flick.x * flick.x;
      carry.mode = "throw";
      carry.land = carry.originLanding;
      carry.flick = flick;
      carry.time = 0;
      carry.start = { x: carry.x, feet: carry.feet };
    }
    function flingPassenger(id, track, end, time) {
      if (!perch || perch.bar || perch.id !== id || !running() || hidden || trip || storm || escapeRun) return;
      const tail = track.filter((sample) => time - sample.time <= 100);
      tail.push({ ...end, time });
      const flick = flickAtRelease(tail, 1.4, 76);
      if (!flick) return;
      const point = resolveLanding(perch);
      carry = {
        x: point.x, feet: point.feet + perch.lift,
        originLanding: { id, offset: perch.offset },
      };
      perch = null;
      change(1);
      launchGuest(flick);
      activeAt = performance.now();
      request();
    }
    const gravity = 2600;
    function releaseVelocity(track) {
      const end = track.at(-1);
      const index = track.findLastIndex((sample) => Math.hypot(end.x - sample.x, end.y - sample.y) > 2);
      if (index < 0) return { vx: 0, vy: 0 };
      const tip = track[index + 1];
      const keep = progress((85 - (end.time - tip.time)) / 55);
      if (!keep || tip.time - track[index].time > 85) return { vx: 0, vy: 0 };
      let start = track[index], first = start;
      for (let prior = index - 1; prior >= 0; prior--) {
        const sample = track[prior];
        const projection = (first.x - sample.x) * (end.x - start.x) +
          (first.y - sample.y) * (end.y - start.y);
        if (first.time - sample.time > 85 || projection <= 0) break;
        first = sample;
        if (tip.time - start.time < 70) start = sample;
      }
      const dx = end.x - start.x, lift = start.y - end.y;
      const distance = Math.hypot(dx, lift);
      const speed = distance * 1000 / Math.max(24, tip.time - start.time);
      const travel = Math.hypot(end.x - first.x, end.y - first.y);
      const limit = travel * 3.6 + Math.max(0, travel - 180) * 7;
      const impulse = keep * Math.min(Math.max(0, speed - 60) * 0.9, limit, 2400);
      const gain = impulse / distance;
      return { vx: dx * gain, vy: lift * gain, fling: impulse >= 1300 };
    }
    function freeFall(velocity) {
      carry.mode = "free";
      carry.land = null;
      carry.fling = velocity.fling;
      const bar = el("bar");
      if (bar?.offsetWidth && !bar.classList.contains("trial")) {
        carry.bar = {
          left: bar.offsetLeft - size * 0.25,
          right: bar.offsetLeft + bar.offsetWidth + size * 0.25,
          feet: height - bar.offsetTop,
        };
      }
      carry.start = { feet: carry.feet };
      carry.vx = velocity.vx;
      carry.vy = velocity.vy;
    }
    function releaseGuest(left, screenY, time) {
      if (!moveGuest(left, screenY, time)) return false;
      const velocity = releaseVelocity(carry.track);
      const cable = !velocity.fling && !carry.land && wireAt(left, screenY);
      if (carry.land && !velocity.fling) finishCarry();
      else if (cable) catchWire(cable);
      else freeFall(velocity);
      return true;
    }
    function cancelGuest() {
      if (carry?.mode !== "hold") return;
      if (!carry.moved) {
        perch = carry.originLanding;
        carry = null;
        change(0);
      } else if (carry.land) finishCarry();
      else freeFall({ vx: 0, vy: 0, fling: false });
    }
    function carryFrame(dt) {
      if (!carry) return false;
      carry.time += dt;
      if (carry.mode === "throw") {
        const amount = progress(carry.time / carry.duration);
        const distance = carry.range * amount;
        carry.x = carry.start.x + carry.flick.x * distance;
        carry.feet = carry.start.feet + carry.flick.feet * distance +
          4 * carry.arc * amount * (1 - amount);
        if (amount >= 1) {
          carry.mode = "away";
          carry.time = 0;
        }
      } else if (carry.mode === "away") {
        if (carry.time >= 0.14) {
          carry.mode = "drop";
          carry.time = 0;
          carry.x = resolveLanding(carry.land).x;
          carry.feet = height + size + 12;
          carry.start = { x: carry.x, feet: carry.feet };
        }
      } else if (carry.mode === "free") {
        const left = carry.x + carry.vx * dt;
        const nextX = carry.fling ? left : clamp(left);
        const nextFeet = carry.feet + (carry.vy - gravity * dt / 2) * dt;
        if (carry.fling && (left < -size || left > width + size || nextFeet > height + size)) {
          carry.mode = "away";
          carry.land = carry.originLanding;
          carry.time = 0;
          carry.x = left;
          carry.feet = nextFeet;
          return true;
        }
        carry.land = crossedCard(nextX, nextFeet);
        carry.x = nextX;
        carry.feet = nextFeet;
        if (nextX !== left) carry.vx = 0;
        carry.vy -= gravity * dt;
        if (carry.land) finishCarry();
        else if (nextX >= 0 && nextX <= width && nextFeet <= surface(nextX) - 3 && carry.vy <= 0)
          finishCarry({ x: clamp(nextX), feet: nextFeet });
      } else if (carry.mode === "drop") {
        const amount = progress(carry.time / 0.62),
          eased = amount * amount * (3 - 2 * amount),
          target = resolveLanding(carry.land);
        carry.x = target.x;
        carry.feet =
          carry.start.feet +
          (target.feet - carry.start.feet) * eased +
          Math.sin(amount * Math.PI) * 8;
        if (amount >= 1) finishCarry();
      }
      return !!carry;
    }
    function drawPush() {
      if (job !== "repair" || row !== 3 || age < 0.06 || age >= 0.41) return;
      const travel = (age - 0.06) / 0.35;
      const left = Math.round(repairing.left - direction * 22 * (1 - travel));
      const top = Math.round(
        height - surface(left) - Math.sin(Math.PI * travel) * 3,
      );
      context.fillStyle = "#8aaccd";
      context.fillRect(left - 7, top - 3, 14, 4);
      context.fillStyle = "#f8fdff";
      context.fillRect(left - 6, top - 5, 12, 4);
      context.fillRect(left - 3, top - 7, 7, 2);
      context.fillRect(left - direction * 9, top - 4, 2, 2);
    }
    function pushSnow(hole) {
      const left = hole.left - direction * 6;
      const level = height - surface(left);
      for (let index = 0; index < (quality ? 4 : 10); index++) {
        powder.push({
          x: left + random() * 6 - 3,
          y: level - 2,
          vx: direction * (15 + random() * 67),
          vy: -38 - random() * 42,
          size: 1 + random() * 1.8,
          life: 0.22 + random() * 0.13,
        });
      }
      hole.depth = Math.max(0, hole.depth - hole.portion);
      if (!hole.depth) holes.shift();
      bankDirty = true;
    }
    function advance(dt) {
      const before = age;
      if (job === "build" && gesture) {
        buildStartedAt = 0;
        job = null;
        change(0);
      }
      age += dt;
      const quiet =
        (job === "build" || row === 0) &&
        !gesture &&
        !storm &&
        (job === "build"
          ? buildStartedAt > 0
          : performance.now() - activeAt >= 3600);
      if (job === "build" && !quiet) {
        buildStartedAt = 0;
        job = null;
        change(0);
      }
      if (row === 0) {
        if (holes.length) repair();
        else if (flags.build && quiet && built < buildEnd && width > home + size * 2.8)
          walk(builderLeft(), "build");
        else if (
          flags.returning &&
          quiet &&
          built === buildEnd &&
          performance.now() - activeAt > 13500
        ) {
          const beside = clamp(ballLeft() - size * 0.8);
          if (Math.abs(position - beside) > 2) walk(beside, null);
        } else if (age > 1.75 && !job && (!built || built === buildEnd)) {
          const away = Math.abs(position - home) > 42;
          walk(away ? home : home + (built ? size : 62 + random() * 55), null);
        }
      } else if (row === 2) {
        const distance = target - position;
        position +=
          Math.sign(distance) * Math.min(Math.abs(distance), speed * dt);
        if (Math.abs(target - position) > 0.01) return;
        if (job === "repair") {
          direction = holes[0].left < position ? -1 : 1;
          change(1);
        } else if (job === "build") {
          direction = 1;
          change(3);
        } else if (job === "home") {
          warmth = 2;
          change(4);
        } else if (job === "inspect") change(1);
        else change(0);
      } else if (row === 1 && age >= 0.42) change(job === "repair" ? 3 : 4);
      else if (row === 3 && job === "repair") {
        if (before < 0.41 && age >= 0.41) pushSnow(repairing);
        if (age >= 0.61) {
          if (holes[0] === repairing) change(3);
          else if (holes.length) repair();
          else backAway();
        }
      } else if (row === 3 && job === "build") {
        built = Math.min(buildEnd, built + dt);
        position = builderLeft();
        paintFriend();
        if (built === buildEnd) backAway();
      } else if (row === 4 && age >= 0.8) {
        job = null;
        change(0);
      }
    }
    function resetPorch() {
      if (!escapeRun) return;
      escapeRun = null;
      porch.clearRect(0, 0, 90, 30);
      guest.style.removeProperty("clip-path");
      guest.style.removeProperty("transform-origin");
      smokeLayer.style.removeProperty("opacity");
      lastEffect = -1;
    }
    function lightCabin(time, opening) {
      const sweep = (start, duration) => progress((time - start) / duration);
      const block = (left, top, span, rows, tint, opacity) => {
        if (opacity <= 0) return;
        porch.globalAlpha = opacity;
        porch.fillStyle = tint;
        porch.fillRect(left, top, span, rows);
      };
      porch.clearRect(0, 0, 90, 30);
      smokeLayer.style.opacity = 1 - sweep(0.03, 0.65) + sweep(1.48, 0.54);
      if (light) {
        block(39, 19, 4, 8, "#233544", opening);
        block(42, 19, 1, 8, "#627786", opening * 0.65);
        block(39, 27, 5, 1, "#627e99", opening * 0.58);
      } else {
        const windows = 1 - sweep(0.035, 0.18) + sweep(1.35, 0.43);
        const door = 1 - sweep(0.19, 0.22) + sweep(0.68, 0.24);
        const snow = 1 - sweep(0.32, 0.25) + sweep(1.05, 0.57);
        escapeRun.windows = windows;

        for (const left of [30, 50]) {
          block(left, 19, 5, 5, "#201d2a", 1 - windows);
          for (const across of [0, 3])
            for (const down of [0, 3])
              block(left + across, 19 + down, 2, 2, "#39485c", 1 - windows);
        }
        block(36, 11, 3, 2, "#324360", 1 - windows);
        block(45, 19, 1, 1, "#312533", 1 - door);
        block(39, 19, 4, 8, "#1e1b27", Math.max(1 - door, opening));
        block(39, 19, 1, 8, "#ffc460", door * (1 - opening * 0.7));
        block(40, 19, 3, 8, "#ffbb59", opening * door * 0.67);
        block(28, 28, 31, 2, "#8eacc7", 1 - snow);
        block(29, 27, 29, 1, "#b8d6e9", 1 - snow);
        block(37, 27, 8, 1, "#ffe498", door * (1 - snow));
        block(39, 28, 5, 1, "#ffbd58", opening * door * 0.8);
      }
      if (time >= 0 && time < 0.35) {
        const pulse = 1 - sweep(0.08, 0.27);
        for (let line = 0; line < 10; line++) {
          const left = 37 + line;
          block(left, 6 + line, 18, 1, "#c7f6ff", pulse * 0.46);
          block(36 - line, 6 + line, 3, 1, "#fafcff", pulse * 0.9);
          const ray = 61 - Math.round(time * 124);
          const begin = Math.max(left, ray);
          block(
            begin,
            line + 6,
            Math.max(0, Math.min(left + 18, ray + 7) - begin),
            1,
            "#f6ffff",
            pulse * 0.97,
          );
        }
        block(29, 25, 30, 1, "#aeeaff", pulse * 0.49);
      }
      porch.globalAlpha = 1;
    }
    function shelter(dt) {
      const door = small ? 63 : 102;
      if (!escapeRun) {
        perch = null;
        const side = position < door ? -1 : 1;
        const approach = door + side * size * 0.48;
        escapeRun = {
          start: position,
          side,
          approach,
          time: 0,
          scale: 1,
          windows: 1,
          run: Math.min(
            0.79,
            Math.max(0.12, Math.abs(position - approach) / 510),
          ),
        };
        job = "shelter";
        guest.style.transformOrigin = "center bottom";
        change(2);
      }
      const route = escapeRun;
      route.time += dt;
      const time = storm.since;
      const approach = progress(route.time / route.run);
      const enter = progress((route.time - route.run) / 0.25);
      const peek = progress((time - 0.89) / 0.23);
      const exit = progress((time - 1.51) / 0.54);
      const ease = (value) => 1 - (1 - value) ** 2;
      const frame = door - size * 0.085;
      const inside = frame - size * 0.29;
      const arrival = approach * (1.36 - 0.36 * approach);
      position = route.start + (route.approach - route.start) * arrival;
      direction = -route.side;
      route.scale = 1 - 0.47 * enter;
      const comingBack = peek > 0;
      if (comingBack) {
        direction = 1;
        position = inside + size * 0.34 * ease(peek) + size * 0.97 * ease(exit);
        route.scale = 0.53 + 0.07 * peek + 0.4 * ease(exit);
      } else if (enter > 0) {
        position = route.approach + (inside - route.approach) * enter;
      }
      const stage =
        exit > 0
          ? "exit"
          : comingBack
            ? "peek"
            : enter >= 1
              ? "inside"
              : enter > 0
                ? "enter"
                : "run";
      if (route.stage !== stage) {
        route.stage = stage;
        change(stage === "peek" || stage === "inside" ? 0 : 2);
      }
      age += dt * (stage === "run" ? 1.5 : 1);
      const exposed = comingBack ? 1 : enter;
      let trim = progress(0.5 + (frame - position) / (size * route.scale));
      if (route.side < 0 && !comingBack) trim = enter;
      if (!exposed) trim = 0;
      const inset = (trim * 100).toFixed(2) + "%";
      guest.style.clipPath =
        direction === 1
          ? "inset(0 0 0 " + inset + ")"
          : "inset(0 " + inset + " 0 0)";
      const opening = comingBack ? peek * (1 - exit) : 4 * enter * (1 - enter);
      lightCabin(time, opening);
    }
    const trolley = el("trolley"),
      pulley = trolley.getContext("2d"),
      rideButton = el("ride");
    let trip = null,
      gates = null;
    function iceGate(layer, left, above, scale, time, arriving) {
      const start = arriving ? 0.23 : 0;
      const duration = arriving ? 0.55 : 0.61;
      const phase = progress((time - start) / duration);
      layer.hidden = phase === 0 || phase === 1;
      if (layer.hidden) return;
      layer.style.transform =
        "translate(" +
        Math.round(left - 48) +
        "px," +
        Math.round(-above - 72) +
        "px)";
      const ink = layer.getContext("2d");
      ink.clearRect(0, 0, 96, 96);
      ink.save();
      ink.translate(48, 72);
      ink.scale(scale, scale);
      const strength = Math.min(1, phase * 5, (1 - phase) * 3.4);
      ink.globalAlpha = strength;
      ink.save();
      ink.scale(1, 0.35);
      ink.rotate((arriving ? -1 : 1) * (phase * 0.75 - 0.3));
      const radius = size * 0.66 * (0.6 + 0.4 * strength);
      const glow = ink.createRadialGradient(0, 0, 0, 0, 0, radius * 1.25);
      glow.addColorStop(0, light ? "#248abc89" : "#85fffdd9");
      glow.addColorStop(1, "#25bfff00");
      ink.fillStyle = glow;
      ink.fillRect(-42, -42, 84, 84);
      ink.strokeStyle = light ? "#1d739d" : "#b2feff";
      ink.lineWidth = 1.8;
      ink.beginPath();
      ink.arc(0, 0, radius, 0, Math.PI * 2);
      ink.stroke();
      for (let ray = 0; ray < 6; ray++) {
        ink.rotate(Math.PI / 3);
        ink.beginPath();
        ink.moveTo(0, 0);
        ink.lineTo(0, radius);
        ink.moveTo(-5, radius - 5);
        ink.lineTo(0, radius - 11);
        ink.lineTo(5, radius - 5);
        ink.stroke();
        ink.fillStyle = light ? "#257baa" : "#fff";
        ink.fillRect(-2, radius - 1, 4, 5);
      }
      ink.restore();
      const sweep = arriving ? (time - 0.43) / 0.29 : (time - 0.08) / 0.26;
      if (sweep > 0 && sweep < 1) {
        const top = -size * (arriving ? sweep : 1 - sweep);
        const band = ink.createLinearGradient(0, top - 7, 0, top + 7);
        band.addColorStop(0, "#62edff00");
        band.addColorStop(0.5, light ? "#228fc8e6" : "#6befffed");
        band.addColorStop(1, "#62edff00");
        ink.fillStyle = band;
        ink.fillRect(-size / 2, top - 7, size, 14);
        ink.fillStyle = "#edffff";
        ink.fillRect(-size / 2 - 2, top - 1, size + 4, 2);
      }
      for (let speck = 0; speck < 10; speck++) {
        const travel = arriving ? 1 - phase : phase;
        const across = Math.sin(7 * speck + 1) * (9 + travel * 25);
        ink.fillStyle = light ? "#3b90b0" : "#ccfeff";
        ink.fillRect(
          Math.round(across),
          -Math.round((8 + speck * 4) * travel),
          2 + (speck % 2),
          3,
        );
      }
      ink.restore();
    }
    function showFold(fold) {
      if (!fold) {
        if (gates) {
          gates.forEach((layer) => layer.remove());
          gates = null;
          guest.style.removeProperty("clip-path");
        }
        return;
      }
      gates ??= [0, 1].map(() => {
        const layer = document.createElement("canvas");
        layer.width = layer.height = 96;
        layer.className = "ice-gate";
        guest.after(layer);
        return layer;
      });
      const { time, origin, ground, edge, above, zoom } = fold;
      iceGate(gates[0], origin, ground, 1, time, false);
      iceGate(gates[1], edge, above, zoom, time, true);
      const cut =
        time < 0.39
          ? progress((time - 0.08) / 0.26)
          : 1 - progress((time - 0.43) / 0.29);
      const points = ["0% 100%"];
      for (let strip = 0; strip < 10; strip++) {
        const line =
          progress(
            cut + Math.sin(strip * 13.9) * 0.095 * Math.sin(cut * Math.PI),
          ) * 100;
        points.push(
          strip * 10 + "% " + line + "%",
          (strip + 1) * 10 + "% " + line + "%",
        );
      }
      guest.style.clipPath =
        cut === 1
          ? "inset(100% 0 0)"
          : cut === 0
            ? "none"
            : "polygon(" + points.join(",") + ",100% 100%)";
    }
    function park() {
      showFold(null);
      trip = null;
      trolley.hidden = true;
      guest.classList.remove("away");
      rideButton.textContent = "上索道";
      rideButton.setAttribute("aria-pressed", "false");
    }
    function fall(reason) {
      if (!trip) return;
      if (trip.stage !== "fall") {
        showFold(null);
        trip = {
          stage: "fall",
          time: 0,
          from: position,
          above: trip.feet,
          feet: trip.feet,
          scale: trip.scale,
        };
        trolley.hidden = true;
      }
      if (reason) trip.reason = reason;
    }
    function wireGuide(path) {
      const matrix = path?.getScreenCTM();
      if (!matrix || !path.getAttribute("d")) return null;
      const boardBox = board.getBoundingClientRect();
      matrix.e -= boardBox.left;
      matrix.f -= boardBox.top;
      const length = path.getTotalLength(),
        span = length * Math.hypot(matrix.a, matrix.b);
      if (span < 20) return null;
      return {
        path, span,
        point: (fraction) => path.getPointAtLength(length * progress(fraction)).matrixTransform(matrix),
      };
    }
    function wireAt(left, screenY) {
      if (!flags.ride || actor || storm || holes.length || !tracks.length) return null;
      const box = board.getBoundingClientRect(),
        feetY = height - carry.feet,
        targets = [{ x: left, y: screenY }, { x: carry.x, y: feetY }];
      const connected = new Map(tracks.map((track) => [
        JSON.stringify([String(track.source), String(track.target)]), track,
      ]));
      let best = 12, hit = null;
      for (const path of board.querySelectorAll("#wires path[data-from][data-to]")) {
        const track = connected.get(JSON.stringify([path.dataset.from, path.dataset.to]));
        if (!track) continue;
        const rect = path.getBoundingClientRect();
        if (!targets.some((point) =>
          point.x + box.left >= rect.left - best && point.x + box.left <= rect.right + best &&
          point.y + box.top >= rect.top - best && point.y + box.top <= rect.bottom + best))
          continue;
        const guide = wireGuide(path);
        if (!guide) continue;
        const steps = Math.min(256, Math.ceil(guide.span / 12));
        let before = guide.point(0);
        for (let index = 1; index <= steps; index++) {
          const after = guide.point(index / steps),
            dx = after.x - before.x, dy = after.y - before.y;
          for (const point of targets) {
            const px = point.x - before.x, py = point.y - before.y,
              part = progress((px * dx + py * dy) / (dx * dx + dy * dy || 1)),
              distance = Math.hypot(px - part * dx, py - part * dy);
            if (distance >= best) continue;
            const fraction = (index - 1 + part) / steps;
            const hook = guide.point(fraction);
            const { k, x, y } = latest.view;
            if (latest.nodes.some((node) =>
              hook.x > node.x * k + x && hook.x < (node.x + node.w) * k + x &&
              hook.y > node.y * k + y && hook.y < (node.y + node.h) * k + y)) continue;
            best = distance;
            hit = { track, guide, fraction };
          }
          before = after;
        }
      }
      return hit;
    }
    function catchWire({ track, guide, fraction }) {
      const slope = guide.point(1).y - guide.point(0).y;
      const sign = fraction > 0.88 ? -1 : fraction < 0.12 ? 1 : slope < -4 ? -1 : 1;
      trip = {
        stage: "slide", time: 0, track, guide,
        source: track.source, target: track.target,
        progress: fraction, speed: sign * 68, scale: 1, feet: carry.feet,
      };
      position = carry.x;
      carry = null;
      change(0);
      rideButton.textContent = "落地";
      rideButton.setAttribute("aria-pressed", "true");
      rideFrame(0);
      placeGuest();
    }
    function slideOnWire(route, dt) {
      const { point, span } = route.guide;
      const margin = Math.min(0.12, 18 / span);
      const nearby = 3 / span;
      const before = point(route.progress - nearby), after = point(route.progress + nearby);
      const angle = Math.atan2(after.y - before.y, after.x - before.x);
      const sign = Math.sign(route.speed);
      route.speed += (sign * 175 + 95 * Math.sin(angle) - route.speed) * dt * 3;
      route.progress += route.speed * dt / span;
      const hook = point(route.progress);
      if ((sign > 0 ? route.progress >= 1 - margin : route.progress <= margin) ||
          hook.x < 0 || hook.x > width || hook.y < 0 || hook.y > height - 18) {
        fall();
        return;
      }
      position = hook.x;
      direction = sign * (Math.cos(angle) < 0 ? -1 : 1);
      route.scale = Math.min(1, Math.max(0.52, latest.view.k * 1.3));
      route.turn = -direction * 0.12 + 0.08 * Math.sin(elapsed * 10);
      route.feet = height - hook.y - size * 0.91 * route.scale;
      const tilt = Math.cos(angle) < 0 ? angle - Math.sign(angle) * Math.PI : angle;
      route.hook = { x: hook.x, y: hook.y, angle: tilt, phase: elapsed, scale: route.scale };
      guest.classList.add("away");
      wheel(route.hook);
    }
    function callRide(selected) {
      if (trip) {
        fall();
        return;
      }
      if (carry || storm || holes.length || hidden || job === "home") return;
      const { k, x, y } = latest.view;
      const routes = tracks.filter(
        (path) =>
          path.start.x < path.end.x &&
          path.left * k + x > 12 &&
          path.end.x * k + x < width - 8 &&
          path.top * k + y > 26 &&
          Math.max(path.start.y, path.end.y) * k + y < height - 40,
      );
      const track =
        routes.find((path) => path.source === selected) ?? routes[0];
      if (!track) {
        rideButton.textContent = "请适配画布";
        return;
      }
      job = null;
      change(1);
      trip = {
        source: track.source,
        target: track.target,
        track,
        stage: "fold",
        time: 0,
        scale: 1,
        feet: surface(position) - 3,
        from: position,
        progress: 0,
        speed: 0,
      };
      rideButton.textContent = "落地";
      rideButton.setAttribute("aria-pressed", "true");
    }
    function refreshRoute() {
      if (!trip && tracks.length && rideButton.textContent === "请适配画布")
        rideButton.textContent = "上索道";
      if (!trip || trip.stage === "fall") return;
      trip.track = tracks.find(
        (path) => path.source === trip.source && path.target === trip.target,
      );
      if (!trip.track) fall();
    }
    function wheel(point) {
      trolley.hidden = !point;
      if (!point) return;
      trolley.style.transform =
        "translate(" + (point.x - 36) + "px," + (point.y - 25) + "px)";
      pulley.clearRect(0, 0, 72, 64);
      pulley.save();
      pulley.translate(36, 25);
      pulley.scale(point.scale, point.scale);
      paintPulley(pulley, point.angle, point.phase, light);
      pulley.restore();
    }
    function rideFrame(dt) {
      const route = trip;
      route.time += dt;
      age += dt;
      const { k, x, y } = latest.view;
      const ratio = route.time;
      const mix = (start, end, amount) => start + (end - start) * amount;
      const stage = (name, action) => {
        route.stage = name;
        route.time = 0;
        change(action);
      };
      if (route.stage === "fall") {
        const amount = progress(ratio / 0.62);
        route.feet =
          mix(route.above, surface(position) - 3, amount * amount) +
          Math.sin(amount * Math.PI) * 13;
        route.scale = mix(route.scale, 1, amount);
        if (amount >= 1) {
          park();
          for (let index = 0; index < 14; index++)
            powder.push({
              x: position,
              y: height - surface(position),
              vx: (random() - 0.5) * 220,
              vy: -55 - random() * 95,
              size: 1 + random() * 2,
              life: 0.3 + random() * 0.22,
            });
          if (route.reason === "home") walk(home, "home");
          else if (holes.length) repair();
          else change(4);
        }
        return;
      }
      if (route.guide) {
        if (!route.guide.path.isConnected) return fall();
        slideOnWire(route, dt);
        return;
      }
      const { left, top, start, end, bend } = route.track;
      const wall = left * k + x,
        roof = top * k + y,
        lip = start.x * k + x,
        port = start.y * k + y,
        gap = (end.x - start.x) * k;
      if (
        wall < 0 ||
        roof < 0 ||
        lip > width ||
        end.x * k + x > width ||
        end.y * k + y < 0 ||
        gap < 5 ||
        Math.max(port, end.y * k + y) > height - 18
      ) {
        fall();
        return;
      }
      const zoom = Math.min(1, Math.max(0.52, k * 1.3)),
        edge = wall - size * zoom * 0.38;
      const roofFeet = height - roof + 3;
      const grabFeet = roofFeet - size * zoom * 0.71;
      const stageTime = route.time;
      route.hook = null;
      route.turn = 0;
      direction = 1;
      if (route.stage === "fold") {
        const above = grabFeet - 36 * zoom;
        const ground = surface(route.from) - 3;
        route.fold = {
          time: stageTime,
          origin: route.from,
          ground,
          edge,
          above,
          zoom,
        };
        const arriving = stageTime >= 0.39;
        position = arriving ? edge : route.from;
        route.feet = arriving ? above : ground;
        route.scale = arriving ? zoom : 1;
        if (arriving && row !== 3) change(3);
        if (stageTime >= 0.78) {
          route.fold = null;
          stage("climb", 3);
        }
        showFold(route.fold);
      } else if (route.stage === "climb") {
        const time = progress(stageTime / 0.94),
          kick = Math.abs(Math.sin(time * 2 * Math.PI));
        position = edge - 5 * kick;
        route.feet = grabFeet - 36 * zoom * (1 - time) + kick * 6;
        route.turn = kick * 0.18;
        if (time === 1) stage("vault", 2);
      } else if (route.stage === "vault") {
        const time = progress(stageTime / 0.43);
        position = mix(edge, wall + size * zoom * 0.48, time);
        route.feet =
          mix(grabFeet, roofFeet, time) +
          Math.sin(Math.PI * time) * size * zoom * 0.99;
        route.turn = Math.PI * 2 * time;
        if (time === 1) stage("roof", 2);
      } else if (route.stage === "roof") {
        const time = progress(stageTime / 1.25);
        position = mix(wall + size * zoom * 0.48, lip, time);
        route.feet = roofFeet + Math.abs(Math.sin(time * 18)) * 2;
        if (time === 1) stage("hook", 2);
      } else {
        const distance = (end.y - start.y) * k;
        if (route.stage === "slide") {
          const slope = distance / Math.hypot(distance, gap);
          route.speed += (0.55 * slope + 0.08 - route.speed * 0.6) * dt;
          if (stageTime > 3.2) route.speed += dt * 0.6;
          route.progress = Math.max(
            0.12,
            Math.min(0.88, route.progress + dt * route.speed),
          );
          if (
            route.progress >= 0.88 ||
            (route.progress <= 0.12 && route.speed < 0 && stageTime > 0.6)
          ) {
            fall();
            return;
          }
        }
        const time = progress(stageTime / 0.52),
          fraction = route.stage === "hook" ? 0.12 : route.progress,
          rest = 1 - fraction;
        const shift =
          3 * rest * fraction * (1 - 2 * fraction) * bend * k +
          gap * fraction * fraction * (3 - 2 * fraction);
        const hookX = lip + shift,
          hookY = port + distance * fraction * fraction * (3 - 2 * fraction);
        const scale = Math.min(zoom, Math.max(0.46, (gap / size) * 0.86));
        const angle = Math.atan2(
          6 * fraction * rest * distance,
          3 * bend * k * (1 - 6 * fraction * rest) + 6 * fraction * rest * gap,
        );
        if (route.stage === "hook") {
          route.scale = mix(zoom, scale, time);
          position = mix(lip, hookX, Math.sqrt(time));
          route.feet = mix(
            roofFeet,
            height - hookY - size * 0.91 * scale,
            time * time,
          );
          if (time === 1) {
            stage("slide", 0);
            route.progress = 0.12;
            route.speed = 0.08;
          }
        } else {
          position = hookX;
          route.scale = scale;
          route.turn =
            -Math.min(0.34, Math.max(-0.34, route.speed * 0.48)) +
            0.08 * Math.sin(elapsed * 10);
          route.feet = height - hookY - size * 0.91 * scale;
          route.hook = {
            x: hookX,
            y: hookY,
            angle,
            phase: elapsed,
            scale: Math.min(1, scale * 1.2),
          };
        }
      }
      if (trip) {
        guest.classList.add("away");
        wheel(trip.hook);
      }
    }

    function atmosphere(dt) {
      warmth = Math.max(0, warmth - dt);
      if (dt && !escapeRun && elapsed - lastEffect < 0.08) return;
      lastEffect = elapsed;
      const phase = still() ? 0 : elapsed;
      if (!light) {
        sky.style.transform =
          "translate(" +
          7 * Math.sin(0.49 * phase) +
          "%," +
          6 * Math.sin(0.79 * phase) +
          "%) skewY(" +
          Math.min(2.3, 3000 / width) * Math.sin(0.62 * phase) +
          "deg)";
        const flicker =
          0.46 +
          0.16 * Math.sin(phase * 4.2) +
          0.095 * Math.sin(phase * 9.1) +
          0.08 * Math.cos(phase * 15);
        lamps.style.opacity =
          (escapeRun?.windows ?? 1) *
          Math.min(1, flicker + Math.min(0.65, warmth));
      }
      const busy = flags.smoke && (working || balls.size || exporting) && !still();
      smokeClock +=
        Math.min(0.35, Math.max(0, phase - lastPuff)) * (busy ? (light ? 1.42 : 2.2) : 1);
      lastPuff = phase;
      if (light && prism < 0) {
        if (busy)
          bow.style.transform =
            "translateX(" + Math.round(Math.sin(phase * 0.65) * 4) + "px) scaleX(1.014)";
        else if (bow.style.transform) bow.style.removeProperty("transform");
      }
      smoke.forEach((puff, index) => {
        const travel = (smokeClock / 2.7 + index / 4) % 1;
        const left = Math.round(
          travel * (12 + 8 * Math.sin(phase * 1.45 + travel * 4)),
        );
        const top = Math.round(-travel * (small ? 20 : 30));
        puff.style.transform =
          "translate(" +
          left +
          "px," +
          top +
          "px) scale(" +
          (travel > 0.58 ? 1.5 : 1) +
          ")";
        puff.style.opacity = (1 - travel) * 0.62;
      });
    }
    function step(dt) {
      if (still() && (holes.length || row || age || built || carry)) reset();
      if (storm?.armed && carry?.land) carry = null;
      if (carry && !hidden) carryFrame(dt);
      if (trip && storm?.armed) fall();
      if (carry) {
        if (dt) age += dt;
      } else if (trip && !hidden) rideFrame(dt);
      else if (storm?.armed && !hidden) shelter(dt);
      else if (!hidden && dt && !actor && !response && !perch) advance(dt);
      if (windAt && performance.now() - windAt > 100) {
        windAt = 0;
        if (!response && Math.abs(wind) > 28) village.respond("wind", Math.sign(wind));
      }
      updateBank();
      atmosphere(dt);
      placeGuest();
    }
    function placeGuest() {
      if (carry) {
        if (hidden) return;
        const column = Math.floor((age / durations[row]) * 8) % 8;
        guest.dataset.duty = carry.mode === "hold" && carry.land ? "cling" : "carry";
        guest.style.backgroundPosition = -column * size + "px " + -row * size + "px";
        const scale = 1.04;
        guest.style.transform =
          "translate(" +
          Math.round(carry.x - size / 2) +
          "px," +
          -Math.round(carry.feet) +
          "px) rotate(0rad) scale(" +
          direction * scale +
          "," +
          scale +
          ")";
        return;
      }
      if (perch && !trip && !escapeRun) return poseOnCard();
      if (response && react()) return;
      if (
        !trip &&
        !hidden &&
        !escapeRun &&
        !storm &&
        running() &&
        performancePose(guest, size, home, surface)
      )
        return;
      clearDuty(guest, trip);
      if (hidden) return;
      const column = Math.floor((age / durations[row]) * 8) % 8;
      guest.style.backgroundPosition = -column * size + "px " + -row * size + "px";
      const scale = trip?.scale ?? escapeRun?.scale ?? 1;
      const feet =
        trip?.feet ?? Math.round((surface(position) - 3) * scale + (small ? 13 : 16) * (1 - scale));
      guest.style.transform =
        "translate(" +
        Math.round(position - size / 2) +
        "px," +
        -feet +
        "px) rotate(" +
        (trip?.turn ?? Math.max(-0.36, Math.min(0.36, wind * 0.00086))) +
        "rad) scale(" +
        direction * scale +
        "," +
        scale +
        ")";
    }
    function hit(left, above) {
      if (hidden || above < 0) return;
      if (perch && !trip && !escapeRun) {
        const feet = resolveLanding(perch).feet + perch.lift;
        if (Math.abs(position - left) < size / 2 && above >= feet && above <= feet + size + 8)
          return "guest";
      }
      if (above > 90) return;
      if (flags.dig && above <= Math.max(ridge(left, true) + 5, 20)) return "snow";
      if (
        !trip && !perch && !carry &&
        Math.abs(position - left) < size / 2 &&
        above <= surface(position) + size
      )
        return "guest";
      if (
        left >= (small ? 25 : 49) &&
        left <= (small ? 106 : 155) &&
        above < (small ? 51 : 70)
      )
        return "home";
    }
    function tap(kind, left) {
      if (kind === "snow") {
        scoop(left);
        if (trip) fall();
        else if (!storm?.armed && (job !== "repair" || holes[0] !== repairing))
          repair();
      } else if (trip) fall(kind);
      else if (storm?.armed) return;
      else if (kind === "guest") {
        carry = null;
        perch = null;
        position = home;
        job = null;
        change(4);
      }
      else if (kind === "home") {
        warmth = 2;
        walk(home, "home");
      } else {
        job = null;
        change(4);
      }
      step(0);
    }
    return {
      respond,
      demonstrate(name) {
        if (name === "returning") {
          built = buildEnd;
          position = clamp(ballLeft() - size * 0.8);
          paintFriend();
        } else if (name === "build") {
          walk(builderLeft(), "build");
        } else if (name === "wind") {
          wind = 510;
          windAt = performance.now();
        }
      },
      delivery,
      selectBox,
      stopReaction,
      disable(name) {
        if (response?.kind === name) stopReaction();
        if (name === "build") {
          if (job === "build") {
            buildStartedAt = 0;
            job = null;
            change(0);
          }
          built = 0;
          modelSnow.hidden = true;
        }
        if (name === "dig") {
          holes.length = 0;
          repairing = null;
          bankDirty = true;
          if (job === "repair") {
            job = null;
            change(0);
          }
        }
      },
      returnToWork() {
        if (built === buildEnd && flags.returning && !response) respond("returning");
      },
      callRide,
      refreshRoute,
      follow() {
        if (!trip || trip.stage === "fall" || !running()) return;
        if (trip.guide) {
          const path = board.querySelector('#wires path[data-from="' + CSS.escape(trip.source) +
            '"][data-to="' + CSS.escape(trip.target) + '"]');
          const guide = wireGuide(path);
          if (!guide) return fall();
          trip.guide = guide;
        }
        rideFrame(0);
        placeGuest();
      },
      followLanding,
      flingPassenger,
      cancelRide() {
        if (trip) {
          park();
          position = home;
          job = null;
          change(0);
          placeGuest();
        }
      },
      grabGuest,
      moveGuest,
      releaseGuest,
      cancelGuest,
      cheer() {
        warmth = 2;
        if (!holes.length && !trip) {
          job = null;
          change(4);
        }
      },
      resume() {
        const atDoor = escapeRun && escapeRun.stage !== "run" && escapeRun.stage !== "exit";
        resetPorch();
        if (job === "shelter") {
          if (atDoor) position = home;
          warmth = 1;
          walk(home, "home");
          step(0);
        }
      },
      step,
      pose: placeGuest,
      drawPush,
      resize,
      reset,
      hit,
      tap,
      stats: () => ({
        ride: trip
          ? {
              stage: trip.stage,
              fold: trip.fold,
              source: trip.source,
              target: trip.target,
              hook: trip.hook,
              progress: trip.progress,
              feet: trip.feet,
            }
          : null,
        shelter: escapeRun?.stage ?? null,
        action: actions[row],
        job,
        built,
        position,
        home,
        warmth,
        holes: holes.map((hole) => hole.depth),
      }),
    };
  }
  function spill(node, count) {
    if (!node || !latest || !running()) return;
    const { x, y, k } = latest.view;
    for (let index = 0; index < count && powder.length < 60; index++) {
      const fraction = (index + 0.5) / count;
      powder.push({
        x: x + (node.x + node.w * fraction) * k,
        y: node.y * k + y - 6,
        vx: (fraction - 0.5) * 123,
        vy: -60 - random() * 60,
        size: 3 + random() * 1.2,
        life: 0.69,
      });
    }
    wake();
  }
  const api = {
    demonstrate: village.demonstrate,
    returnToWork: village.returnToWork,
    selectBox: village.selectBox,
    delivery: village.delivery,
    spill,
    arrive(node) {
      if (!running()) return;
      spill(node, 10);
      village.respond("arrival", latest.view.x + (node.x + node.w / 2) * latest.view.k);
    },
    disable(name) {
      if (name === "wind") wind = windAt = panAt = 0;
      if (name === "storm") {
        dismiss();
        clearRetreat();
      }
      if (name === "rainbow" && prism >= 0) {
        endBow();
        paintDay(-1);
      }
      if (name === "ride") village.cancelRide();
      village.disable(name);
      wake();
    },
    wake() {
      activeAt = performance.now();
      request();
    },
    tracks(value) {
      tracks = value;
      village.refreshRoute();
    },
    ride(id) {
      if (!running() || gesture) return;
      activeAt = performance.now();
      village.callRide(id);
      request();
    },
    dismiss,
    cancelCharge,
    canShake() {
      return running() && !storm && performance.now() >= cooldown;
    },
    charge(id, legs) {
      if (!running() || performance.now() < cooldown || storm?.released) return;
      const node = latest.nodes.find((item) => item.id === id);
      if (!node) return;
      endBow();
      clearRetreat();
      storm ??= createStorm(node);
      storm.charge(legs);
    },
    releaseStorm(id) {
      if (!storm || storm.released || storm.node.id !== id) return false;
      if (!storm.armed || !running()) {
        cancelCharge();
        return false;
      }
      storm.release();
      activeAt = performance.now();
      request();
      return true;
    },
    hit(pos) {
      if (!running()) return;
      return village.hit(pos.x, height - pos.y);
    },
    tap(target, left) {
      if (!running()) return;
      activeAt = performance.now();
      village.tap(target, left);
      request();
    },
    grabGuest(x, y, time) {
      if (!running() || !village.grabGuest(x, y, time)) return false;
      gesture = "guest";
      activeAt = performance.now();
      request();
      return true;
    },
    moveGuest(x, y, time) {
      if (!running() || !village.moveGuest(x, y, time)) return false;
      activeAt = performance.now();
      request();
      return true;
    },
    releaseGuest(x, y, time) {
      const released = village.releaseGuest(x, y, time);
      gesture = null;
      if (released) {
        activeAt = performance.now();
        request();
      }
      return released;
    },
    cancelGuest() {
      village.cancelGuest();
      gesture = null;
      request();
    },
    theme(value) {
      endBow();
      dismiss();
      light = value;
      sync();
    },
    layout,
    shed,
    flingPassenger: village.flingPassenger,
    get enabled() {
      return enabled;
    },
    set enabled(value) {
      enabled = value;
      if (!enabled) {
        elapsed = 0;
        village.reset();
      }
      if (value) quality = 0;
      activeAt = performance.now();
      sync();
    },
    get static() {
      return reduced.matches;
    },
    get detailLoss() {
      return quality;
    },
    resize(nextWidth, nextHeight) {
      endBow();
      dismiss();
      bow.hidden = true;
      width = nextWidth;
      height = nextHeight;
      village.resize();
      sync();
    },
    pause(value) {
      if (paused !== value) {
        paused = value;
        sync();
      }
    },
    gesture(value) {
      const wasRunning = running();
      const now = performance.now();
      if (!value && storm && idle(now)) dismiss();
      gesture = value;
      activeAt = now;
      if (wasRunning !== running()) sync();
    },
    reset() {
      quality = 0;
      endBow();
      dismiss();
      village.reset();
      for (const edge of edges) edge.changed = true;
      for (const state of levels.values())
        state.levels.splice(0, state.levels.length, ...state.base);
      sync();
    },
    stats(details = false) {
      return {
        cooldown,
        snowDepths: details ? edges.map((edge) => [...edge.levels]) : undefined,
        prism,
        bowPaints,
        calmPaints,
        skyCost,
        strikes,
        storm: storm?.stats() ?? null,
        village: village.stats(),
        enabled,
        quality,
        visible: visible(),
        running: running(),
        flakes: flakes.length,
        edges: edges.length,
        bursts,
        hits,
        powder: powder.length,
        count,
        callbacks,
        capPaints,
        draws,
        pixels: canvas.width * canvas.height,
        costs: Array.from(samples.slice(0, Math.min(count, samples.length))),
      };
    },
  };
  function wake(event) {
    if (!running()) return;
    if (event && idle(performance.now())) village.returnToWork();
    activeAt = performance.now();
    if (!previous) request();
  }
  listen(board, "pointermove", wake, { passive: true });
  listen(window, "focus", wake);
  listen(window, "blur", () => {
    if (storm || retreat) {
      dismiss();
      sync();
    }
  });
  listen(document, "visibilitychange", () => {
    if (!document.hidden) {
      if (idle(performance.now())) village.returnToWork();
      activeAt = performance.now();
    }
    sync();
  });
  listen(reduced, "change", () => {
    sync();
    api.onchange?.();
  });
  observe(new IntersectionObserver((entries) => {
    intersecting = entries[0].isIntersecting;
    if (intersecting) activeAt = performance.now();
    sync();
  }),canvas);
  cleanup(()=>{cancel(); freezeSky();});
  return api;
}

const paintNimbus = (function () {
  "use strict";

  const PX = 2;
  const GW = 108;
  const GH = 46;
  const OX = 54;
  const OY = 24;

  const PALETTES = {
    dark: {
      shades: [
        null,
        "#14192d",
        "#222a47",
        "#354368",
        "#556e94",
        "#8eb3cf",
        "#ccf4f9",
      ],
      outline: null,

      flashShades: [
        null,
        "#2d396a",
        "#4c629f",
        "#7696d1",
        "#a5cbf0",
        "#d7f4ff",
        "#ffffff",
      ],
      ambientCharge: [74, 212, 232],
      ambientPulse: [176, 238, 255],
      fissureOuter: "#35a9d9",
      fissureMid: "#8ef5ff",
      fissureCore: "#ffffff",
      fissureViolet: "#8d92ff",
      dischargeCore: "#e8ffff",
    },
    light: {
      shades: [
        null,
        "#384561",
        "#4f5f7e",
        "#6d7f9f",
        "#95a8c4",
        "#c7d8e8",
        "#f2f9ff",
      ],
      outline: "#3e4c68",
      flashShades: [
        null,
        "#50638f",
        "#748bbd",
        "#9ab4df",
        "#c3dbf7",
        "#e6f6ff",
        "#ffffff",
      ],
      ambientCharge: [78, 134, 206],
      ambientPulse: [160, 216, 255],
      fissureOuter: "#3f76d4",
      fissureMid: "#73dcff",
      fissureCore: "#ffffff",
      fissureViolet: "#6e75e8",
      dischargeCore: "#ffffff",
    },
  };

  function hash2(x, y, seed) {
    let h =
      Math.imul(x, 374761393) ^
      Math.imul(y, 668265263) ^
      Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  const FISSURE_NETWORK = {
    deep: [
      {
        threshold: 0.08,
        speed: 1.35,
        phaseOffset: 0.0,
        pts: [
          [34, 19],
          [37, 21],
          [39, 24],
          [43, 25],
          [46, 28],
          [50, 30],
          [53, 33],
          [54, 36],
        ],
      },
      {
        threshold: 0.18,
        speed: 1.15,
        phaseOffset: 2.1,
        pts: [
          [66, 20],
          [63, 23],
          [60, 24],
          [58, 28],
          [55, 31],
          [54, 35],
        ],
      },
    ],

    mid: [
      {
        threshold: 0.12,
        speed: 1.65,
        phaseOffset: 0.4,
        pts: [
          [20, 28],
          [24, 29],
          [28, 28],
          [32, 31],
          [36, 30],
          [40, 33],
          [45, 32],
          [49, 35],
          [53, 37],
          [54, 39],
        ],
      },
      {
        threshold: 0.32,
        speed: 1.9,
        phaseOffset: 1.7,
        pts: [
          [81, 29],
          [77, 30],
          [73, 29],
          [69, 32],
          [65, 31],
          [61, 34],
          [57, 35],
          [55, 38],
          [54, 39],
        ],
      },
      {
        threshold: 0.48,
        speed: 2.25,
        phaseOffset: 3.1,
        pts: [
          [44, 23],
          [46, 26],
          [49, 27],
          [51, 31],
          [54, 33],
          [53, 36],
          [54, 39],
        ],
      },
    ],

    front: [
      {
        threshold: 0.58,
        speed: 2.8,
        phaseOffset: 0.9,
        pts: [
          [38, 27],
          [41, 29],
          [44, 28],
          [47, 31],
          [51, 33],
        ],
      },
      {
        threshold: 0.68,
        speed: 3.1,
        phaseOffset: 2.5,
        pts: [
          [67, 28],
          [63, 30],
          [60, 29],
          [57, 32],
          [55, 36],
        ],
      },
      {
        threshold: 0.78,
        speed: 3.6,
        phaseOffset: 4.2,
        pts: [
          [51, 34],
          [53, 36],
          [54, 39],
          [56, 36],
          [58, 34],
        ],
      },
    ],
  };

  function makeOffscreen(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  function bakeGridCanvas(grid, shades, outlineColor) {
    const c = makeOffscreen(GW * PX, GH * PX);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;

    if (outlineColor) {
      ctx.fillStyle = outlineColor;
      for (let y = 1; y < GH - 1; y++) {
        for (let x = 1; x < GW - 1; x++) {
          if (grid[y * GW + x] !== 0) continue;
          const touchTop = grid[(y - 1) * GW + x] !== 0;
          const touchBottom = grid[(y + 1) * GW + x] !== 0;
          const touchLeft = grid[y * GW + (x - 1)] !== 0;
          const touchRight = grid[y * GW + (x + 1)] !== 0;
          if (!touchTop && !touchBottom && !touchLeft && !touchRight) continue;

          if (touchTop || y >= 24 || ((touchLeft || touchRight) && y >= 15)) {
            ctx.globalAlpha = touchTop ? 0.58 : 0.34;
            ctx.fillRect(x * PX, y * PX, PX, PX);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    for (let tone = 1; tone <= 6; tone++) {
      const color = shades[tone];
      if (!color) continue;
      ctx.fillStyle = color;
      for (let y = 0; y < GH; y++) {
        let runStart = -1;
        for (let x = 0; x <= GW; x++) {
          const match = x < GW && grid[y * GW + x] === tone;
          if (match && runStart === -1) {
            runStart = x;
          } else if (!match && runStart !== -1) {
            ctx.fillRect(runStart * PX, y * PX, (x - runStart) * PX, PX);
            runStart = -1;
          }
        }
      }
    }

    return c;
  }

  function bakeFlashCanvas(grid, flashShades) {
    const c = makeOffscreen(GW * PX, GH * PX);
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;

    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const tone = grid[y * GW + x];
        if (tone === 0) continue;

        const dx = (x - OX) / 36;
        const dy = (y - 31) / 17;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 1.25) continue;

        const intensity = Math.max(0, 1 - dist * 0.78);
        const boostTone = Math.min(
          6,
          Math.max(tone, Math.round(2 + intensity * 4)),
        );
        ctx.fillStyle = flashShades[boostTone];
        ctx.globalAlpha = Math.min(1, intensity * 0.92);
        ctx.fillRect(x * PX, y * PX, PX, PX);
      }
    }

    ctx.globalAlpha = 1;
    return c;
  }

  function compilePolyline(pts) {
    const pixels = [];
    for (let i = 0; i < pts.length - 1; i++) {
      let x0 = pts[i][0];
      let y0 = pts[i][1];
      const x1 = pts[i + 1][0];
      const y1 = pts[i + 1][1];
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      while (true) {
        if (
          !pixels.length ||
          pixels[pixels.length - 1][0] !== x0 ||
          pixels[pixels.length - 1][1] !== y0
        ) {
          pixels.push([x0, y0]);
        }
        if (x0 === x1 && y0 === y1) break;
        const e2 = err * 2;
        if (e2 > -dy) {
          err -= dy;
          x0 += sx;
        }
        if (e2 < dx) {
          err += dx;
          y0 += sy;
        }
      }
    }
    return pixels;
  }

  let sharedGrids = null;
  let compiledFissures = null;
  const themeCache = { dark: null, light: null };

  function ensureAssets(light) {
    if (!sharedGrids) {
      sharedGrids = {};
      for (const [name, encoded] of Object.entries({
        far: "+Pj4+Pj4+Pj4+Pj4+PiQJvj4+CAOJQb4+PgYBjUW+Pj4AAZNFvj44AZtBvj4wBZ9LlgG+PggBsUOGC4FFvj4AAY9BAUERQQFBAUEFR5N+PgGXQQ1BAUEBQQFBAUEbQb44A4dBAUEBQQ1BAUEBTw9FAUUDRb4yAYdBAUEBQQFJAUEBQQFBAUsAzUEBRQFFBUDBvi4Bg1MIzQDBAMEAxUEBQQFHAMUAwQlDviQFg1MAwQbPAMEAyUEBRwDFAMEPQ74aBYlBAMEAwQTBBsCAwIEEwQDBBMlDAMEAwQTBAMVFAUEBQQNFvhADh0EBQQVAwQDBCsCAwIDAhsEGywDBAMEIxUEBTwVBvgoDhUsAwwFBBMCAwIDCgEaAwITAgMCAwIDAjMCAwIVHAMEAwQDBAMEEw74EAYNBAUUBRwDBAMECwITAgMBKhMCAwIDAgMCAwIzAgMNLAMEAwQbHRb4BgQDFAMEAwQ7EgMCGQACAxIDQgMCAwIDAgMKHAMEGwIDAgMCFRQVHtgGAwQDBAMEAwQDBAsCEzoBMCoYAgMCAyIEAwQrAgMCAw0EBTwDBAMF0AIzAgMCAyoBAgECaBEgARIBAgEqAwIDIhQDBAMEKwIDAtAzAgM6AQIByAIBAgECAQIBAwIDOgwDBAMEAwQbAgMCA9gaAxoBAgECAQIB+CgSAQIBAhEjAgMCAxoBAgHYOgECIfg4AgECAQIBAgkSAwIDAgMaAQIB+AACAQI5+EhBAgESAQIBAhH4MAn4uAIBAgECEfj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pg=",
        mid: "+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+PjILkgeAAb4+IgeLR4YDh0GBTb4+EAOLQQFBCUedRb4+CgGLQQFBAUEBQRlBAUEBQQFDBUG+PgYBg1UBQQlBAUUBTwDBAMEBS744AYNBAVMDQQFBAUUBUwDBAMEPUb4mAYFDAMEAwQDBAMEA2QDBAMEAwQDBBMFBAUEBSQ1AwUO+FguBRwDBAMEAwQDBAMFbAMEAwQDBAsNbAMEAwUDBgX4MBYtFAVTJAMEAwQDBAMEOwIFDAMEAwQDBAMEAwQDBCsCA/ggDgQFZEsEAwQDBAMEAwRLAgUMAwQDBAMEAwQDBDsCAwL4GAYFHAMEAwQDBCMECwIDAgMCAworAhMCAwIDIgQDBFsCAwIDAgMaLgXYBiQDBAMEAwRLAgMCAwIDMhMCAwIDAgMaDFsCEwQFBAUEBSwDBAUGBcAEAwRLAgMCA1oBAgECAQoDOgECCwIDAgMCAwIDAgMCAxIDDAMEAwQDBEsFqA40AwIDAgMCAwIDHAMEAyIBAgECAQRKAQIJEgMCAwIDAgMCAxoMAwQDBAMEAwQrAgMCA6AMEwQbKgMEAwQDBCsBAgEEAwQTBAMCAQIBAgECQQIDBAMEAwQTAgFTAgMCAwoMAwQDiAsCAwIDAgMCAxoBBEsCGwRLCiEEAwQTBAMEAwQrAgsEAwQrAgMSBCsCAwJwAgECAQIBEiEDAgM6ARoDagETAgMCAwIDAgMCAwIDGgETAgMCAwIDGgECAQMCAxoZaGkyAQIRAgkCAwoBAgECAQIBAgEKAwIDagECAQIJKgESAQIZCgECOWjZAlECAQIBAgECkQLJeEkA+fmBiBkw+fkJICn4CPnx+HD50figERj5Kfj4SCkAcfj4+EH4+PgoIfj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+NA=",
        front:
          "+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+PgALvj4+BgOLQ74+PAWDQQFBAUEFfj46AYdDAMsBiBO+PgYJiAGBQQFDAMUAwQDBAMGCA4NBAUEBRwG+PgWBQQFDA4IBgUMAwQDBAMEMw4FLAMEAwQDBAb44A4FBAUcAwQDBgAGDAMEAwQDBDMVDAMEAwQDBCv42AYMAwQDBDMFGwIjAgMCDAUMAwQ7AgMCAwIIPviIDAMEKwITAhMCAwIDAgMCBTw7AgMCAwIDAAY8Dvh4IwIDAgMyAzIEAwQDBDtKARQDBDv4eAMCAwIDQggyAwQDBDsCAzoBAgwDBAMEKwID+HABIgECAQIRGCEbAgMCAzoBAgECAQIREwIDAgMqAfh4EQIBAiEoGQMCAwIDKgECAQIBAiEQCQIDKgECAfiYMVABAgECAQJpMAkCAQIh+Pg4EQIBAil4Mfj4UDn4+PgwGfj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj42A==",
        scudLeft:
          "+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+PgAJvj4+CAOHAMG+Pj4GAYbAgMC+Pj4GAsCAxr4+PgoAgn4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+PhwAgQDBAMEAvj4+BgCAwIDAgMS+Pj4EAEaAQIJ+Pj4GCn4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+NA=",
        scudRight:
          "+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+PiwFvj4+DAOFQ74+PggAwULAgMC+Pj4KAoBAgH4+Pj4+Pj4+Pj4+Pj4oB4FFvj4+BAGBQwDBAsCBfj4+AgTAgMaAfj4+BADGgECAfj4+DAJ+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+PAK+Pj4QAIjAvj4+BgBAgECAQIR+Pj4GDH4+Pg4Afj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+Pj4+GA=",
      })) {
        const grid = new Uint8Array(GW * GH);
        let index = 0;
        for (const token of atob(encoded)) {
          const code = token.charCodeAt(0),
            end = index + (code >> 3) + 1;
          grid.fill(code & 7, index, end);
          index = end;
        }
        sharedGrids[name] = grid;
      }
      compiledFissures = {
        deep: FISSURE_NETWORK.deep.map((f) => ({
          ...f,
          pixels: compilePolyline(f.pts),
        })),
        mid: FISSURE_NETWORK.mid.map((f) => ({
          ...f,
          pixels: compilePolyline(f.pts),
        })),
        front: FISSURE_NETWORK.front.map((f) => ({
          ...f,
          pixels: compilePolyline(f.pts),
        })),
      };
    }

    const key = light ? "light" : "dark";
    if (!themeCache[key]) {
      const pal = PALETTES[key];
      themeCache[key] = {
        pal,
        far: bakeGridCanvas(sharedGrids.far, pal.shades, pal.outline),
        mid: bakeGridCanvas(sharedGrids.mid, pal.shades, pal.outline),
        front: bakeGridCanvas(sharedGrids.front, pal.shades, null),
        scudLeft: bakeGridCanvas(sharedGrids.scudLeft, pal.shades, pal.outline),
        scudRight: bakeGridCanvas(
          sharedGrids.scudRight,
          pal.shades,
          pal.outline,
        ),
        farFlash: bakeFlashCanvas(sharedGrids.far, pal.flashShades),
        midFlash: bakeFlashCanvas(sharedGrids.mid, pal.flashShades),
      };
    }

    return themeCache[key];
  }

  function drawFissureLayer(
    brush,
    fissures,
    pal,
    charge,
    pulse,
    phase,
    offsetX,
    offsetY,
    layerAlpha,
  ) {
    if (charge <= 0.04 && pulse <= 0.02) return;

    const baseX = -OX * PX + offsetX;
    const baseY = -OY * PX + offsetY;

    for (let i = 0; i < fissures.length; i++) {
      const f = fissures[i];
      const active = Math.max(
        pulse,
        (charge - f.threshold) / Math.max(0.18, 1 - f.threshold),
      );
      if (active <= 0) continue;

      const strength = Math.min(1, active);
      const pts = f.pixels;
      const len = pts.length;

      const head = ((phase * f.speed + f.phaseOffset) % 1.45) - 0.15;
      const flicker = 0.72 + 0.28 * Math.sin(phase * 19 + f.phaseOffset * 5.7);

      const visibleCount =
        pulse > 0.15
          ? len
          : Math.max(3, Math.ceil(len * (0.28 + strength * 0.72)));

      for (let k = 0; k < visibleCount; k++) {
        const t = k / Math.max(1, len - 1);
        const distToHead = Math.abs(t - head);
        const wave = Math.max(0, 1 - distToHead * 3.8);
        const energy = Math.min(
          1,
          pulse * 1.15 + wave * (0.45 + strength * 0.55) + strength * 0.22,
        );
        if (energy < 0.16) continue;

        const px = Math.round(baseX + pts[k][0] * PX);
        const py = Math.round(baseY + pts[k][1] * PX);

        if (energy > 0.42) {
          brush.fillStyle =
            (k & 1) === 0 ? pal.fissureOuter : pal.fissureViolet;
          brush.globalAlpha = layerAlpha * energy * 0.38 * flicker;
          brush.fillRect(px - PX, py, PX * 3, PX);
          brush.fillRect(px, py - PX, PX, PX * 3);
        }

        brush.fillStyle = energy > 0.78 ? pal.fissureCore : pal.fissureMid;
        brush.globalAlpha = Math.min(
          1,
          layerAlpha * (0.35 + energy * 0.65) * flicker,
        );
        brush.fillRect(px, py, PX, PX);
      }
    }
  }

  function drawDischargeNode(brush, pal, charge, pulse, phase) {
    const energy = Math.min(
      1,
      pulse * 1.2 + Math.max(0, (charge - 0.35) / 0.65) * 0.85,
    );
    if (energy <= 0.02) return;

    const flicker = 0.76 + 0.24 * Math.sin(phase * 28.3);
    const cx = 0;
    const cy = 30;

    const r = 12 + energy * 16 + pulse * 14;
    const g = brush.createRadialGradient(cx, cy, 0, cx, cy, r);
    const [cr, cg, cb] = pulse > 0.25 ? pal.ambientPulse : pal.ambientCharge;
    g.addColorStop(
      0,
      \`rgba(\${cr},\${cg},\${cb},\${(0.55 * energy * flicker).toFixed(3)})\`,
    );
    g.addColorStop(
      0.5,
      \`rgba(\${cr},\${cg},\${cb},\${(0.18 * energy).toFixed(3)})\`,
    );
    g.addColorStop(1, \`rgba(\${cr},\${cg},\${cb},0)\`);
    brush.fillStyle = g;
    brush.globalAlpha = 1;
    brush.fillRect(cx - r, cy - r, r * 2, r * 2);

    brush.fillStyle = pal.fissureMid;
    brush.globalAlpha = Math.min(1, energy * 0.85 * flicker);
    brush.fillRect(-PX * 2, cy - PX, PX * 4, PX * 2);

    brush.fillStyle = pal.dischargeCore;
    brush.globalAlpha = Math.min(1, (0.45 + energy * 0.55) * flicker);
    brush.fillRect(-PX, cy - PX, PX * 2, PX * 2);

    if (charge > 0.62 || pulse > 0.2) {
      const tick = Math.floor(phase * 14);
      const sparkCount = pulse > 0.2 ? 5 : 3;
      brush.fillStyle = pal.fissureCore;
      for (let s = 0; s < sparkCount; s++) {
        const h1 = hash2(tick + s * 7, 19, 91);
        const h2 = hash2(tick + s * 13, 37, 97);
        const sx = Math.round(((h1 - 0.5) * 18) / PX) * PX;
        const sy = cy + Math.round(1 + h2 * (pulse > 0.2 ? 6 : 4)) * PX;
        brush.globalAlpha = (0.35 + energy * 0.55) * (1 - h2 * 0.4);
        brush.fillRect(sx, sy, PX, PX);
      }
    }
  }

  function paintNimbus(brush, charge, pulse, phase, light) {
    if (!brush) return;

    const c = Math.max(0, Math.min(1, Number.isFinite(charge) ? charge : 0));
    const p = Math.max(0, Math.min(1, Number.isFinite(pulse) ? pulse : 0));
    const t = Number.isFinite(phase) ? phase : 0;
    const opacity = brush.globalAlpha;
    const assets = ensureAssets(Boolean(light));
    const { pal } = assets;

    const farDx = Math.round(Math.sin(t * 0.75) * 2.2);
    const farDy = Math.round(Math.cos(t * 0.62) * 1.4);

    const midDx = Math.round(Math.sin(t * 1.05 + 0.6) * 0.8);
    const midDy = Math.round(Math.sin(t * 0.92 + 0.3) * 0.9);

    const frontDx = Math.round(
      Math.sin(t * 1.38 + 1.5) * 2.6 + Math.sin(t * 2.9) * c * 0.6,
    );
    const frontDy = Math.round(Math.cos(t * 1.18 + 1.1) * 1.5);

    const scudLDx = Math.round(Math.sin(t * 0.95 + 2.4) * 3.8);
    const scudLDy = Math.round(Math.cos(t * 0.85 + 0.8) * 2.0);

    const scudRDx = Math.round(Math.sin(t * 1.12 + 0.9) * 4.4);
    const scudRDy = Math.round(Math.cos(t * 0.78 + 2.0) * 2.2);

    const rumbleX =
      c > 0.72 || p > 0.1
        ? Math.round(Math.sin(t * 37) * (p * 1.8 + Math.max(0, c - 0.72) * 2.2))
        : 0;
    const rumbleY = p > 0.15 ? Math.round(Math.cos(t * 43) * p * 1.4) : 0;

    const drawX = -OX * PX;
    const drawY = -OY * PX;

    brush.save();
    brush.imageSmoothingEnabled = false;

    const auraStrength = Math.min(1, p * 0.85 + c * 0.35);
    if (auraStrength > 0.02) {
      const [ar, ag, ab] = p > 0.2 ? pal.ambientPulse : pal.ambientCharge;
      const rx = 96;
      const ry = 42;
      brush.save();
      brush.scale(1, ry / rx);
      const grad = brush.createRadialGradient(
        0,
        6 * (rx / ry),
        8,
        0,
        6 * (rx / ry),
        rx,
      );
      const peak = (light ? 0.24 : 0.36) * auraStrength;
      grad.addColorStop(0, \`rgba(\${ar},\${ag},\${ab},\${peak.toFixed(3)})\`);
      grad.addColorStop(
        0.55,
        \`rgba(\${ar},\${ag},\${ab},\${(peak * 0.34).toFixed(3)})\`,
      );
      grad.addColorStop(1, \`rgba(\${ar},\${ag},\${ab},0)\`);
      brush.fillStyle = grad;
      brush.fillRect(-rx, 6 * (rx / ry) - rx, rx * 2, rx * 2);
      brush.restore();
    }

    brush.drawImage(
      assets.far,
      drawX + farDx + rumbleX,
      drawY + farDy + rumbleY,
    );
    const farFlashAlpha = Math.min(
      0.95,
      p * 0.92 + c * c * 0.18 * (0.65 + 0.35 * Math.sin(t * 11)),
    );
    if (farFlashAlpha > 0.03) {
      brush.globalAlpha = opacity * farFlashAlpha;
      brush.drawImage(
        assets.farFlash,
        drawX + farDx + rumbleX,
        drawY + farDy + rumbleY,
      );
      brush.globalAlpha = opacity * 1;
    }

    drawFissureLayer(
      brush,
      compiledFissures.deep,
      pal,
      c,
      p,
      t,
      farDx + rumbleX,
      farDy + rumbleY,
      0.82,
    );

    brush.globalAlpha = opacity * 0.94;
    brush.drawImage(assets.scudLeft, drawX + scudLDx, drawY + scudLDy);
    brush.drawImage(assets.scudRight, drawX + scudRDx, drawY + scudRDy);
    brush.globalAlpha = opacity * 1;

    brush.drawImage(
      assets.mid,
      drawX + midDx + rumbleX,
      drawY + midDy + rumbleY,
    );

    const midFlashAlpha = Math.min(
      1,
      p * 0.96 + c * c * 0.24 * (0.6 + 0.4 * Math.sin(t * 15 + 1.1)),
    );
    if (midFlashAlpha > 0.03) {
      brush.globalAlpha = opacity * midFlashAlpha;
      brush.drawImage(
        assets.midFlash,
        drawX + midDx + rumbleX,
        drawY + midDy + rumbleY,
      );
      brush.globalAlpha = opacity * 1;
    }

    drawFissureLayer(
      brush,
      compiledFissures.mid,
      pal,
      c,
      p,
      t,
      midDx + rumbleX,
      midDy + rumbleY,
      0.95,
    );

    brush.drawImage(
      assets.front,
      drawX + frontDx + rumbleX,
      drawY + frontDy + rumbleY,
    );

    drawFissureLayer(
      brush,
      compiledFissures.front,
      pal,
      c,
      p,
      t,
      frontDx + rumbleX,
      frontDy + rumbleY,
      1.0,
    );
    drawDischargeNode(brush, pal, c, p, t);

    brush.restore();
  }

  return paintNimbus;
})();

function paintDaySky(ctx, width, height, seconds) {
  if (!ctx || !(width > 0 && height > 0)) return;

  const clamp01 = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v);
  const smooth = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);

  const narrow = width < 560;
  const isStorm = Number.isFinite(seconds) && seconds >= 0 && seconds < 5.5;
  const s = isStorm ? seconds : -1;

  const stormFadeOut = isStorm ? 1 - smooth(4.15, 5.5, s) : 0;
  const stormPresence = isStorm ? smooth(0, 0.16, s) * stormFadeOut : 0;
  const cloudPart = isStorm ? easeOut(clamp01(s / 1.65)) : 0;
  const stormCloudAlpha = isStorm
    ? smooth(0, 0.14, s) * (1 - smooth(0.8, 3.9, s) * 0.65) * stormFadeOut
    : 0;
  const rimGlowAlpha = isStorm
    ? smooth(0.08, 0.72, s) * (1 - smooth(2.35, 4.45, s))
    : 0;
  const rayAlpha = isStorm
    ? smooth(0.14, 0.92, s) * (1 - smooth(2.65, 4.65, s))
    : 0;
  const mistAlpha = isStorm
    ? smooth(0.12, 0.95, s) * (1 - smooth(3.4, 5.25, s))
    : 0;
  const sweep = clamp01((s - 0.82) / 1.62);
  const bowReveal = sweep * (1.22 - 0.22 * sweep);
  const bowAlpha = isStorm
    ? smooth(0.78, 1.58, s) * (1 - smooth(3.95, 5.5, s))
    : 0;
  const secReveal = isStorm ? easeOut(clamp01((s - 1.38) / 1.48)) : 0;
  const secAlpha = isStorm
    ? smooth(1.32, 2.05, s) * (1 - smooth(3.65, 5.05, s))
    : 0;

  function softEllipse(target, cx, cy, rx, ry, stops, rot, focusX, focusY) {
    if (rx <= 0.5 || ry <= 0.5) return;
    target.save();
    target.translate(cx, cy);
    if (rot) target.rotate(rot);
    target.scale(rx, ry);
    const g = target.createRadialGradient(
      focusX || 0,
      focusY || 0,
      0.02,
      0,
      0,
      1,
    );
    for (let i = 0; i < stops.length; i++)
      g.addColorStop(stops[i][0], stops[i][1]);
    target.fillStyle = g;
    target.beginPath();
    target.arc(0, 0, 1, 0, Math.PI * 2);
    target.fill();
    target.restore();
  }

  ctx.save();

  const washTopAlpha = 0.11 + 0.095 * stormPresence * (1 - cloudPart * 0.25);
  const skyWash = ctx.createLinearGradient(0, 0, 0, height);
  skyWash.addColorStop(0, \`rgba(130, 182, 222, \${washTopAlpha.toFixed(4)})\`);
  skyWash.addColorStop(
    0.38,
    \`rgba(166, 206, 234, \${(washTopAlpha * 0.48).toFixed(4)})\`,
  );
  skyWash.addColorStop(
    0.76,
    \`rgba(202, 226, 242, \${(washTopAlpha * 0.12).toFixed(4)})\`,
  );
  skyWash.addColorStop(1, "rgba(218, 234, 245, 0)");
  ctx.fillStyle = skyWash;
  ctx.fillRect(0, 0, width, height);

  if (rayAlpha > 0.005 || rimGlowAlpha > 0.005) {
    const riftX = width * (narrow ? 0.38 : 0.41);
    const coolA = Math.max(rayAlpha, rimGlowAlpha) * 0.17;
    softEllipse(
      ctx,
      riftX + width * 0.08,
      height * 0.36,
      width * (narrow ? 0.56 : 0.38),
      height * 0.52,
      [
        [0, \`rgba(116, 158, 198, \${coolA.toFixed(4)})\`],
        [0.55, \`rgba(148, 186, 218, \${(coolA * 0.42).toFixed(4)})\`],
        [1, "rgba(176, 206, 230, 0)"],
      ],
    );
  }

  const scaleX = narrow
    ? Math.max(0.58, width / 560)
    : Math.min(1.18, width / 1280);
  const scaleY = Math.min(1.08, height / 250);
  const farDrift = isStorm ? s * (narrow ? 4.2 : 6.5) * stormFadeOut : 0;

  const farWisps = narrow
    ? [
        [
          width * 0.14 - farDrift * 0.5,
          height * 0.1,
          118 * scaleX,
          24 * scaleY,
          0.14,
        ],
        [
          width * 0.86 + farDrift * 0.5,
          height * 0.12,
          126 * scaleX,
          26 * scaleY,
          0.14,
        ],
        [
          width * 0.54 + farDrift * 0.3,
          height * 0.07,
          130 * scaleX,
          18 * scaleY,
          0.08,
        ],
      ]
    : [
        [
          width * 0.15 - farDrift * 0.5,
          height * 0.11,
          210 * scaleX,
          26 * scaleY,
          0.15,
        ],
        [
          width * 0.84 + farDrift * 0.5,
          height * 0.13,
          225 * scaleX,
          28 * scaleY,
          0.15,
        ],
        [
          width * 0.67 + farDrift * 0.35,
          height * 0.07,
          175 * scaleX,
          20 * scaleY,
          0.09,
        ],
        [
          width * 0.31 - farDrift * 0.3,
          height * 0.08,
          165 * scaleX,
          19 * scaleY,
          0.08,
        ],
      ];

  for (let i = 0; i < farWisps.length; i++) {
    const [wx, wy, rx, ry, a] = farWisps[i];
    softEllipse(ctx, wx, wy + 5, rx, ry, [
      [0, \`rgba(138, 170, 202, \${a.toFixed(4)})\`],
      [0.62, \`rgba(164, 192, 218, \${(a * 0.45).toFixed(4)})\`],
      [1, "rgba(186, 208, 228, 0)"],
    ]);
    softEllipse(ctx, wx - rx * 0.06, wy - 2, rx * 0.88, ry * 0.72, [
      [0, \`rgba(255, 255, 255, \${(a * 2.8).toFixed(4)})\`],
      [0.65, \`rgba(246, 251, 255, \${(a * 1.1).toFixed(4)})\`],
      [1, "rgba(246, 251, 255, 0)"],
    ]);
  }

  if (rayAlpha > 0.005) {
    const sunX = width * (narrow ? 0.37 : 0.4);
    const sunY = height * 0.06;

    softEllipse(ctx, sunX, sunY, width * (narrow ? 0.34 : 0.2), height * 0.36, [
      [0, \`rgba(255, 250, 228, \${(0.58 * rayAlpha).toFixed(4)})\`],
      [0.36, \`rgba(255, 234, 176, \${(0.3 * rayAlpha).toFixed(4)})\`],
      [0.72, \`rgba(255, 226, 162, \${(0.09 * rayAlpha).toFixed(4)})\`],
      [1, "rgba(255, 226, 162, 0)"],
    ]);

    const shafts = [
      {
        ox: -0.045,
        tilt: -0.34,
        rx: narrow ? 26 : 44,
        ry: height * 0.86,
        power: 0.26,
        phase: 0.0,
      },
      {
        ox: 0.015,
        tilt: -0.25,
        rx: narrow ? 36 : 62,
        ry: height * 0.96,
        power: 0.34,
        phase: 1.2,
      },
      {
        ox: 0.075,
        tilt: -0.17,
        rx: narrow ? 24 : 42,
        ry: height * 0.84,
        power: 0.24,
        phase: 2.5,
      },
      {
        ox: 0.135,
        tilt: -0.1,
        rx: narrow ? 18 : 30,
        ry: height * 0.72,
        power: 0.16,
        phase: 3.7,
      },
    ];

    for (let i = 0; i < shafts.length; i++) {
      const sh = shafts[i];
      const sway = 0.88 + 0.12 * Math.sin(s * 1.45 + sh.phase);
      const sx = sunX + width * sh.ox + cloudPart * width * 0.018;

      const midX = sx - Math.sin(sh.tilt) * sh.ry * 0.48;
      const midY = sunY + Math.cos(sh.tilt) * sh.ry * 0.48;
      const p = sh.power * rayAlpha * sway;

      softEllipse(
        ctx,
        midX,
        midY,
        sh.rx * 1.35,
        sh.ry * 0.62,
        [
          [0, \`rgba(255, 232, 168, \${(p * 0.82).toFixed(4)})\`],
          [0.45, \`rgba(255, 224, 154, \${(p * 0.38).toFixed(4)})\`],
          [0.78, \`rgba(255, 234, 184, \${(p * 0.1).toFixed(4)})\`],
          [1, "rgba(255, 234, 184, 0)"],
        ],
        sh.tilt,
        0,
        -0.42,
      );

      softEllipse(
        ctx,
        midX,
        midY,
        sh.rx * 0.62,
        sh.ry * 0.56,
        [
          [0, \`rgba(255, 253, 242, \${(p * 1.05).toFixed(4)})\`],
          [0.52, \`rgba(255, 245, 212, \${(p * 0.42).toFixed(4)})\`],
          [1, "rgba(255, 245, 212, 0)"],
        ],
        sh.tilt,
        0,
        -0.48,
      );
    }
  }

  if (bowAlpha > 0.004 && bowReveal > 0.004) {
    const apexY = narrow
      ? Math.min(height * 0.44, 104)
      : Math.min(height * 0.38, 87);
    const footY = height * (narrow ? 0.94 : 0.96);
    const archH = Math.max(50, footY - apexY);
    const halfSpan = narrow
      ? width * 0.47
      : Math.min(width * 0.38, Math.max(350, archH * 2.48));
    const R = (halfSpan * halfSpan + archH * archH) / (2 * archH);
    const cx = width * 0.5;
    const cy = apexY + R;
    const halfTheta = Math.asin(Math.min(0.985, (halfSpan * 1.08) / R));
    const startAng = -Math.PI / 2 - halfTheta;
    const endAng = -Math.PI / 2 + halfTheta;
    const bandW = narrow
      ? Math.max(16, Math.min(24, height * 0.088))
      : Math.max(20, Math.min(30, height * 0.105));

    const bw = ctx.canvas.width,
      bh = ctx.canvas.height;
    let buf = paintDaySky._buf;
    const canOffscreen =
      typeof document !== "undefined" || typeof OffscreenCanvas !== "undefined";

    if (canOffscreen) {
      if (!buf) {
        buf =
          typeof document !== "undefined"
            ? document.createElement("canvas")
            : new OffscreenCanvas(bw, bh);
        paintDaySky._buf = buf;
      }
      if (buf.width !== bw || buf.height !== bh) {
        buf.width = bw;
        buf.height = bh;
      }
    } else {
      buf = null;
    }

    const target = buf ? buf.getContext("2d") : ctx;
    const sx = buf ? bw / width : 1;
    const sy = buf ? bh / height : 1;

    target.save();
    if (buf) {
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.clearRect(0, 0, bw, bh);
      target.setTransform(sx, 0, 0, sy, 0, 0);
    }

    const innerR = R - bandW * 0.62;
    const innerW = bandW * 1.05;
    const innerGrad = target.createRadialGradient(
      cx,
      cy,
      Math.max(1, innerR - innerW * 0.5),
      cx,
      cy,
      innerR + innerW * 0.5,
    );
    innerGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    innerGrad.addColorStop(0.58, "rgba(248, 253, 255, 0.24)");
    innerGrad.addColorStop(1, "rgba(240, 249, 255, 0)");
    target.strokeStyle = innerGrad;
    target.lineWidth = innerW;
    target.lineCap = "butt";
    target.beginPath();
    target.arc(cx, cy, innerR, startAng, endAng);
    target.stroke();

    const pInner = Math.max(1, R - bandW * 0.68);
    const pOuter = R + bandW * 0.68;
    const pGrad = target.createRadialGradient(cx, cy, pInner, cx, cy, pOuter);
    pGrad.addColorStop(0.0, "rgba(156, 134, 224, 0)");
    pGrad.addColorStop(0.14, "rgba(152, 130, 220, 0.34)"); // airy lavender
    pGrad.addColorStop(0.27, "rgba(112, 152, 226, 0.44)"); // soft sky indigo
    pGrad.addColorStop(0.41, "rgba(92, 194, 228, 0.48)"); // mist cyan
    pGrad.addColorStop(0.55, "rgba(124, 212, 168, 0.44)"); // pale sea-mint
    pGrad.addColorStop(0.68, "rgba(244, 214, 118, 0.48)"); // sunlit gold
    pGrad.addColorStop(0.8, "rgba(244, 164, 108, 0.46)"); // warm peach
    pGrad.addColorStop(0.9, "rgba(234, 124, 122, 0.36)"); // muted coral-rose
    pGrad.addColorStop(1.0, "rgba(234, 124, 122, 0)");

    target.strokeStyle = pGrad;
    target.lineWidth = bandW * 1.36;
    target.beginPath();
    target.arc(cx, cy, R, startAng, endAng);
    target.stroke();

    if (secAlpha > 0.005 && secReveal > 0.01) {
      const secR = R + bandW * 1.32;
      const secW = bandW * 0.92;
      const sInner = Math.max(1, secR - secW * 0.55);
      const sOuter = secR + secW * 0.55;
      const sGrad = target.createRadialGradient(cx, cy, sInner, cx, cy, sOuter);
      const sr = clamp01(secAlpha * secReveal);
      sGrad.addColorStop(0.0, "rgba(230, 132, 128, 0)");
      sGrad.addColorStop(0.2, \`rgba(230, 132, 126, \${(0.14 * sr).toFixed(4)})\`);
      sGrad.addColorStop(
        0.45,
        \`rgba(238, 206, 124, \${(0.13 * sr).toFixed(4)})\`,
      );
      sGrad.addColorStop(0.7, \`rgba(112, 192, 206, \${(0.13 * sr).toFixed(4)})\`);
      sGrad.addColorStop(
        0.88,
        \`rgba(146, 132, 218, \${(0.11 * sr).toFixed(4)})\`,
      );
      sGrad.addColorStop(1.0, "rgba(146, 132, 218, 0)");

      target.strokeStyle = sGrad;
      target.lineWidth = secW * 1.1;
      target.beginPath();
      target.arc(cx, cy, secR, startAng, endAng);
      target.stroke();
    }

    if (buf) {
      target.globalCompositeOperation = "destination-in";
      const vMask = target.createLinearGradient(0, 0, 0, height);
      vMask.addColorStop(0.0, "rgba(0,0,0,0)");
      vMask.addColorStop(0.14, "rgba(0,0,0,0.86)");
      vMask.addColorStop(0.38, "rgba(0,0,0,1)");
      vMask.addColorStop(0.64, "rgba(0,0,0,0.78)");
      vMask.addColorStop(0.84, "rgba(0,0,0,0.22)");
      vMask.addColorStop(0.96, "rgba(0,0,0,0.02)");
      vMask.addColorStop(1.0, "rgba(0,0,0,0)");
      target.fillStyle = vMask;
      target.fillRect(0, 0, width, height);

      const leftEdge = cx - halfSpan * 1.06;
      const rightEdge = cx + halfSpan * 1.06;
      const spanW = rightEdge - leftEdge;
      const hMask = target.createLinearGradient(leftEdge, 0, rightEdge, 0);
      hMask.addColorStop(0.0, "rgba(0,0,0,0)");
      hMask.addColorStop(0.18, "rgba(0,0,0,1)");
      hMask.addColorStop(0.82, "rgba(0,0,0,1)");
      hMask.addColorStop(1.0, "rgba(0,0,0,0)");
      target.fillStyle = hMask;
      target.fillRect(0, 0, width, height);

      if (bowReveal < 1) {
        const sweepRight = leftEdge + spanW * (bowReveal * 1.34);
        const featherW = Math.max(70, spanW * 0.34);
        const rMask = target.createLinearGradient(
          sweepRight - featherW,
          0,
          sweepRight,
          0,
        );
        rMask.addColorStop(0.0, "rgba(0,0,0,1)");
        rMask.addColorStop(0.55, "rgba(0,0,0,0.48)");
        rMask.addColorStop(1.0, "rgba(0,0,0,0)");
        target.fillStyle = rMask;
        target.fillRect(0, 0, width, height);
      }

      target.restore();

      ctx.save();
      ctx.globalAlpha = bowAlpha * (narrow ? 0.95 : 0.9);
      ctx.drawImage(buf, 0, 0, width, height);
      ctx.restore();
    } else {
      target.restore();
    }
  }

  const partShift = width * (narrow ? 0.16 : 0.12) * cloudPart * stormFadeOut;

  const dailyCloudBanks = narrow
    ? [
        {
          dir: -1,
          x: width * 0.08 - partShift * 0.45,
          y: height * 0.08,
          s: 0.72,
        },
        {
          dir: 1,
          x: width * 0.92 + partShift * 0.45,
          y: height * 0.09,
          s: 0.74,
        },
      ]
    : [
        { dir: -1, x: width * 0.1 - partShift * 0.4, y: height * 0.09, s: 1.0 },
        {
          dir: -1,
          x: width * 0.24 - partShift * 0.55,
          y: height * 0.05,
          s: 0.76,
        },
        { dir: 1, x: width * 0.9 + partShift * 0.4, y: height * 0.1, s: 1.04 },
        {
          dir: 1,
          x: width * 0.76 + partShift * 0.55,
          y: height * 0.05,
          s: 0.78,
        },
      ];

  for (let i = 0; i < dailyCloudBanks.length; i++) {
    const b = dailyCloudBanks[i];
    const rx = 128 * scaleX * b.s;
    const ry = 30 * scaleY * b.s;

    softEllipse(ctx, b.x, b.y + ry * 0.34, rx, ry, [
      [0, "rgba(136, 166, 198, 0.20)"],
      [0.58, "rgba(162, 188, 214, 0.10)"],
      [1, "rgba(182, 204, 224, 0)"],
    ]);

    softEllipse(
      ctx,
      b.x - b.dir * rx * 0.12,
      b.y - ry * 0.12,
      rx * 0.88,
      ry * 0.86,
      [
        [0, "rgba(255, 255, 255, 0.74)"],
        [0.56, "rgba(246, 251, 255, 0.38)"],
        [1, "rgba(246, 251, 255, 0)"],
      ],
    );
  }

  if (stormCloudAlpha > 0.005) {
    const cleftX = width * (narrow ? 0.39 : 0.41);
    const openDist = width * (narrow ? 0.23 : 0.18) * cloudPart;

    function drawPartingBank(anchorX, side) {
      const bankX = anchorX + side * openDist;
      const baseRx = (narrow ? 104 : 178) * scaleX;
      const baseRy = (narrow ? 30 : 38) * scaleY;

      softEllipse(
        ctx,
        bankX + side * baseRx * 0.16,
        height * 0.13,
        baseRx * 1.08,
        baseRy * 1.02,
        [
          [0, \`rgba(116, 144, 178, \${(0.34 * stormCloudAlpha).toFixed(4)})\`],
          [0.55, \`rgba(144, 172, 202, \${(0.18 * stormCloudAlpha).toFixed(4)})\`],
          [1, "rgba(168, 192, 216, 0)"],
        ],
      );

      softEllipse(
        ctx,
        bankX + side * baseRx * 0.65,
        height * 0.08,
        baseRx * 0.82,
        baseRy * 0.82,
        [
          [0, \`rgba(128, 156, 188, \${(0.28 * stormCloudAlpha).toFixed(4)})\`],
          [0.6, \`rgba(160, 186, 212, \${(0.13 * stormCloudAlpha).toFixed(4)})\`],
          [1, "rgba(180, 202, 222, 0)"],
        ],
      );

      softEllipse(
        ctx,
        bankX - side * baseRx * 0.08,
        height * 0.06,
        baseRx * 0.84,
        baseRy * 0.78,
        [
          [0, \`rgba(255, 254, 250, \${(0.82 * stormCloudAlpha).toFixed(4)})\`],
          [0.58, \`rgba(232, 242, 252, \${(0.44 * stormCloudAlpha).toFixed(4)})\`],
          [1, "rgba(220, 234, 246, 0)"],
        ],
      );

      if (rimGlowAlpha > 0.005) {
        const rimX = bankX - side * baseRx * 0.44;
        const rimY = height * 0.12;
        softEllipse(ctx, rimX, rimY, baseRx * 0.56, baseRy * 0.72, [
          [0, \`rgba(255, 253, 240, \${(0.72 * rimGlowAlpha).toFixed(4)})\`],
          [0.42, \`rgba(255, 230, 168, \${(0.36 * rimGlowAlpha).toFixed(4)})\`],
          [0.78, \`rgba(255, 224, 154, \${(0.09 * rimGlowAlpha).toFixed(4)})\`],
          [1, "rgba(255, 224, 154, 0)"],
        ]);
      }
    }

    drawPartingBank(cleftX - width * (narrow ? 0.18 : 0.13), -1);
    drawPartingBank(cleftX + width * (narrow ? 0.24 : 0.17), 1);
  }

  if (mistAlpha > 0.005) {
    const ribbons = [
      {
        bx: 0.26,
        y: 0.34,
        rx: narrow ? 130 : 240,
        ry: 22 * scaleY,
        speed: 12,
        tone: "warm",
        a: 0.22,
      },
      {
        bx: 0.68,
        y: 0.44,
        rx: narrow ? 140 : 260,
        ry: 24 * scaleY,
        speed: 9.5,
        tone: "cool",
        a: 0.18,
      },
      {
        bx: 0.46,
        y: 0.6,
        rx: narrow ? 150 : 290,
        ry: 26 * scaleY,
        speed: 14,
        tone: "white",
        a: 0.16,
      },
    ];
    for (let i = 0; i < ribbons.length; i++) {
      const m = ribbons[i];
      const mx = width * m.bx + s * m.speed * (narrow ? 0.6 : 1);
      const my = height * m.y + Math.sin(s * 0.9 + i * 2.1) * 3;
      const ma = m.a * mistAlpha;
      const col =
        m.tone === "warm"
          ? ["255, 248, 226", "255, 242, 212"]
          : m.tone === "cool"
            ? ["226, 240, 252", "200, 224, 244"]
            : ["255, 255, 255", "238, 247, 254"];

      softEllipse(ctx, mx, my, m.rx, m.ry, [
        [0, \`rgba(\${col[0]}, \${ma.toFixed(4)})\`],
        [0.55, \`rgba(\${col[1]}, \${(ma * 0.45).toFixed(4)})\`],
        [1, \`rgba(\${col[1]}, 0)\`],
      ]);
    }
  }

  ctx.restore();
}

function paintPulley(ctx, angle, phase, light) {
  if (!ctx) return;

  const ang = Number.isFinite(angle) ? angle : 0;
  const t = Number.isFinite(phase) ? phase : 0;

  const pal = light
    ? {
        outline: "#2b3d4f",
        plateDark: "#475c72",
        plateLit: "#869fb8",
        brassDark: "#9e6a2b",
        brassMid: "#d99e44",
        brassHi: "#fff1b8",
        groove: "#2a3848",
        wireStrut: "#4c6278",
        wireHi: "#a7bfd4",
        gripDark: "#59331d",
        gripMid: "#945834",
        gripHi: "#d49a68",
        sparkGlow: "#f09426",
        sparkCore: "#ffffff",
        sparkCool: "#38a8d8",
      }
    : {
        outline: "#16202c",
        plateDark: "#3c4f66",
        plateLit: "#9ec0db",
        brassDark: "#8c5a22",
        brassMid: "#eab354",
        brassHi: "#fff7cf",
        groove: "#1b2636",
        wireStrut: "#7b95b0",
        wireHi: "#cde5f8",
        gripDark: "#4a2917",
        gripMid: "#8a502d",
        gripHi: "#e3ac76",
        sparkGlow: "#ffc252",
        sparkCore: "#ffffff",
        sparkCool: "#7ef2ff",
      };

  const wheelOffsetY = -4.2;
  const axleX = -Math.sin(ang) * wheelOffsetY;
  const axleY = Math.cos(ang) * wheelOffsetY;

  ctx.save();

  const sway =
    Math.max(-0.26, Math.min(0.26, ang * 0.28)) + Math.sin(t * 10.5) * 0.035;
  ctx.save();
  ctx.translate(axleX, axleY);
  ctx.rotate(sway);

  const barY = 10 - axleY;
  const loopY = 5.4;
  const barHalf = 6.2;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, loopY);
  ctx.lineTo(-barHalf + 0.8, barY);
  ctx.moveTo(0, loopY);
  ctx.lineTo(barHalf - 0.8, barY);
  ctx.stroke();

  ctx.strokeStyle = pal.wireStrut;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, loopY);
  ctx.lineTo(-barHalf + 0.8, barY);
  ctx.moveTo(0, loopY);
  ctx.lineTo(barHalf - 0.8, barY);
  ctx.stroke();

  ctx.strokeStyle = pal.wireHi;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-0.4, loopY + 1);
  ctx.lineTo(-barHalf + 1.4, barY - 1.2);
  ctx.stroke();

  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, loopY, 1.8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = pal.brassMid;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, loopY, 1.8, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-barHalf, barY);
  ctx.lineTo(barHalf, barY);
  ctx.stroke();

  ctx.strokeStyle = pal.gripMid;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-barHalf, barY);
  ctx.lineTo(barHalf, barY);
  ctx.stroke();

  ctx.strokeStyle = pal.gripHi;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-barHalf + 1.2, barY - 0.6);
  ctx.lineTo(barHalf - 1.2, barY - 0.6);
  ctx.stroke();

  ctx.fillStyle = pal.brassMid;
  ctx.fillRect(-barHalf - 1.2, barY - 1.4, 2.2, 2.8);
  ctx.fillRect(barHalf - 1.0, barY - 1.4, 2.2, 2.8);
  ctx.fillStyle = pal.brassHi;
  ctx.fillRect(-barHalf - 1.0, barY - 1.2, 1.4, 1.0);
  ctx.fillRect(barHalf - 0.8, barY - 1.2, 1.4, 1.0);

  ctx.restore();

  ctx.save();
  ctx.rotate(ang);

  const wy = wheelOffsetY;
  const wheelR = 4.6;

  ctx.fillStyle = pal.outline;
  ctx.beginPath();
  ctx.arc(0, wy, wheelR + 1.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.brassDark;
  ctx.beginPath();
  ctx.arc(0, wy, wheelR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.brassMid;
  ctx.beginPath();
  ctx.arc(-0.4, wy - 0.5, wheelR - 0.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.groove;
  ctx.beginPath();
  ctx.arc(0, wy, wheelR - 1.5, 0, Math.PI * 2);
  ctx.fill();

  const spin = t * 15;
  ctx.strokeStyle = pal.brassHi;
  ctx.lineWidth = 1.05;
  ctx.lineCap = "round";
  for (let i = 0; i < 3; i++) {
    const a = spin + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(0, wy);
    ctx.lineTo(Math.cos(a) * (wheelR - 1.6), wy + Math.sin(a) * (wheelR - 1.6));
    ctx.stroke();
  }

  ctx.strokeStyle = pal.brassHi;
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(0, wy, wheelR - 0.5, -Math.PI * 0.85, -Math.PI * 0.25);
  ctx.stroke();

  ctx.fillStyle = pal.outline;
  ctx.beginPath();
  ctx.moveTo(-3.3, wy + 0.4);
  ctx.quadraticCurveTo(-3.2, 1.4, 0, 2.2);
  ctx.quadraticCurveTo(3.2, 1.4, 3.3, wy + 0.4);
  ctx.arc(0, wy, 3.3, 0, Math.PI, true);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = pal.plateDark;
  ctx.beginPath();
  ctx.moveTo(-2.3, wy + 0.3);
  ctx.quadraticCurveTo(-2.2, 0.8, 0, 1.3);
  ctx.quadraticCurveTo(2.2, 0.8, 2.3, wy + 0.3);
  ctx.arc(0, wy, 2.3, 0, Math.PI, true);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = pal.plateLit;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.arc(0, wy, 1.85, -Math.PI * 0.9, -Math.PI * 0.2);
  ctx.stroke();

  ctx.fillStyle = pal.brassMid;
  ctx.beginPath();
  ctx.arc(0, wy, 1.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.brassHi;
  ctx.fillRect(-0.8, wy - 0.9, 1.0, 1.0);

  const contactPulse = 0.65 + 0.35 * Math.sin(t * 26);
  ctx.fillStyle = pal.sparkGlow;
  ctx.globalAlpha = (light ? 0.55 : 0.72) * contactPulse;
  ctx.beginPath();
  ctx.arc(-1.2, 0, 2.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = pal.sparkCore;
  ctx.globalAlpha = 0.92 * contactPulse;
  ctx.beginPath();
  ctx.arc(-0.8, 0, 1.15, 0, Math.PI * 2);
  ctx.fill();

  const streakLen = 7.5 + 2.5 * Math.sin(t * 22);
  const sg = ctx.createLinearGradient(-1, 0, -1 - streakLen, -1.6);
  sg.addColorStop(0, pal.sparkCore);
  sg.addColorStop(0.45, pal.sparkGlow);
  sg.addColorStop(1, "rgba(255, 200, 90, 0)");
  ctx.strokeStyle = sg;
  ctx.globalAlpha = light ? 0.72 : 0.85;
  ctx.lineWidth = 1.25;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-1.2, -0.2);
  ctx.lineTo(-1.2 - streakLen, -1.6);
  ctx.stroke();

  for (let i = 0; i < 3; i++) {
    const life = (t * 2.9 + i * 0.34) % 1;
    const fade = Math.sin(life * Math.PI);
    if (fade < 0.08) continue;

    const sx = -3.2 - life * (11.5 + i * 3.2);
    const sy =
      -0.8 - life * (3.2 + (i % 2) * 2.8) + Math.sin(life * 5 + i) * 1.1;
    const r = (2.1 + (i === 0 ? 1.0 : 0.35)) * (0.45 + 0.55 * fade);

    ctx.strokeStyle = i === 1 ? pal.sparkCool : pal.sparkGlow;
    ctx.globalAlpha = (light ? 0.78 : 0.9) * fade;
    ctx.lineWidth = light ? 1.7 : 1.5;
    ctx.beginPath();
    ctx.moveTo(sx - r, sy);
    ctx.lineTo(sx + r, sy);
    ctx.moveTo(sx, sy - r);
    ctx.lineTo(sx, sy + r);
    ctx.stroke();

    ctx.strokeStyle = pal.sparkCore;
    ctx.globalAlpha = 0.95 * fade;
    ctx.lineWidth = 0.85;
    const rIn = r * 0.62;
    ctx.beginPath();
    ctx.moveTo(sx - rIn, sy);
    ctx.lineTo(sx + rIn, sy);
    ctx.moveTo(sx, sy - rIn);
    ctx.lineTo(sx, sy + rIn);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.restore();
}`;
