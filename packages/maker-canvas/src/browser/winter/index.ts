import { snowSource } from './snow.js';
import { gestureSource } from './gestures.js';
import { winterMarkup } from './scene.js';

export const winterSource = `function mountWinter(board, readScene, host, listen, observe, cleanup, preference) {
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = ${JSON.stringify(winterMarkup)};
  const el = (id) => root.getElementById(id);
  const stage = el("stage");

  const parcel = document.createElement("div");
  parcel.id = "parcel";
  parcel.hidden = true;
  el("guest").before(parcel);
  let working = false,
    exporting = false,
    sequencePresent = false;
  const balls = new Map();
  function clearBalls() {
    for (const row of balls.values()) row.remove();
    balls.clear();
  }
  function frameProgress(card) {
    const id = card.dataset.id;
    if (!id || snow.static || !snow.enabled || document.hidden) return;
    const meter = card.querySelector(".sequence-progress progress");
    let row = balls.get(id);
    if (!meter) {
      if (row) {
        if (
          !card.querySelector(".sequence-error") &&
          card.querySelector(".sequence-status")?.textContent !== "已取消" &&
          row.dataset.full === "true"
        )
          snow.spill(nodes.get(id), row.childElementCount);
        row.remove();
        balls.delete(id);
      }
      return;
    }
    const count = Math.min(12, Math.floor((12 * meter.value) / meter.max));
    if (!row) {
      row = document.createElement("div");
      row.className = "frame-balls";
      el("caps").append(row);
      balls.set(id, row);
    }
    row.dataset.full = String(meter.value === meter.max);
    while (row.childElementCount > count) row.lastChild.remove();
    while (row.childElementCount < count) row.append(document.createElement("i"));
    positionBalls(id, row);
  }
  function positionBalls(id, row) {
    const node = nodes.get(id);
    if (!node) return;
    row.style.width = node.w + "px";
    row.style.transform = "translate(" + node.x + "px," + node.y + "px) translateY(-100%)";
  }
  const output = document.getElementById("error");
  if (output)
    observe(
      new MutationObserver((entries) => {
        if (!snow.enabled || snow.static || document.hidden) return;
        for (const record of entries) {
          const text = record.addedNodes[0]?.textContent || "";
          if (/^正在汇总素材 |^正在准备序列帧导出包/.test(text)) {
            if (!exporting) snow.delivery("carry");
            exporting = true;
          } else if (text.startsWith("导出完成：")) {
            exporting = false;
            snow.delivery("saved");
          } else if (text.startsWith("已发起下载：")) {
            exporting = false;
            snow.delivery("download");
          } else if (exporting && /失败|取消|未保存/.test(text)) {
            exporting = false;
            snow.delivery("cancel");
          }
        }
      }),
      output,
      { childList: true },
    );

  ${snowSource}
  const snow = createSnow(el("air"));
  if (!preference.enabled) snow.enabled = false;
  let nodes = new Map(),
    canvasId,
    actor = null,
    drag = null,
    pendingFrame = 0,
    seen = new Map(),
    state;
  const refresh = () => {
    if (snow.enabled && !pendingFrame) pendingFrame = requestAnimationFrame(layout);
  };
  const night = () => {
    const light = document.documentElement.dataset.theme === "light";
    stage.dataset.theme = light ? "light" : "dark";
    snow.theme(light);
  };
  observe(new MutationObserver(night), document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  observe(
    new ResizeObserver(() => {
      snow.resize(board.clientWidth, board.clientHeight);
      refresh();
    }),
    board,
  );
  function syncSwitch() {
    stage.classList.toggle("winter", snow.enabled);
    stage.hidden = !snow.enabled;
    el("switch").textContent = snow.enabled ? "❄ 飘雪 · 开" : "❄ 飘雪 · 关";
    el("switch").setAttribute("aria-checked", String(snow.enabled));
  }

  let expiry;
  let routes = [],
    frost = new Set(),
    oldPhases = new Map(),
    targets = new Map(),
    initialized = false,
    frozen = new Set(),
    pulses = new Map();
  const effects = el("signals"),
    emblem = el("emblem"),
    burst = el("burst");
  const clampUnit = (value) => Math.min(1, Math.max(0, value));
  const smooth = (value) => {
    const part = clampUnit(value);
    return part * part * (3 - 2 * part);
  };
  const timeNow = () => performance.now();
  const isActive = (status) => status === "running" || status === "pending";
  const available = (id) => nodes.has(id) && visibleCard(nodes.get(id));
  const signalId = (from, to) => JSON.stringify([from, to]);
  const cards = new Map();
  const marks = new Map();
  const pathsByKey = new Map();

  function clearActor() {
    clearTimeout(expiry);
    actor = null;
    targets.clear();
    pulses.clear();
    seen.clear();
    squad.clear();
    oldPhases.clear();
    hadFailure = false;
    frost.clear();
    initialized = false;
    clearDuty(el("guest"));
    removeSignals();
  }
  function removeSignals() {
    for (const collection of [marks, pathsByKey]) {
      for (const item of collection.values()) item.element.remove();
      collection.clear();
    }
    routes = [];
    cards.clear();
    frozen.clear();
  }
  el("switch").onclick = () => {
    preference.enabled = !snow.enabled;
    setEnabled(preference.enabled);
  };
  function setEnabled(enabled) {
    if (snow.enabled === enabled) return;
    clearActor();
    clearBalls();
    sequencePresent = false;
    working = exporting = false;
    if (snow.enabled) {
      stop({ type: "blur" });
      cancelAnimationFrame(pendingFrame);
      pendingFrame = 0;
      nodes.clear();
      canvasId = undefined;
    }
    snow.enabled = enabled;
    watchBoard();
    syncSwitch();
    refresh();
  }
  for (const type of ["pointerdown", "click", "dblclick", "contextmenu", "wheel"])
    root.addEventListener(type, (event) => event.stopPropagation());
  root.addEventListener(
    "keydown",
    (event) => {
      event.stopPropagation();
      if (event.key === "Delete" || event.key === "Backspace") event.preventDefault();
    },
    true,
  );
  snow.onchange = () => {
    if (snow.static) {
      clearActor();
      clearBalls();
      sequencePresent = false;
      working = exporting = false;
    }
    syncSwitch();
    refresh();
  };
  function visibleCard(card) {
    const { k, x, y, width, height } = state;
    return (
      card.y * k + y > 45 &&
      card.y * k + y < height - 5 &&
      Math.min(width, (card.x + card.w) * k + x) - Math.max(0, card.x * k + x) > 38
    );
  }
  function realScene(doc, snapshot) {
    const waiting = new Set(),
      paused = new Set(),
      stale = new Set(),
      nextPhases = new Map(),
      busy = new Set(snapshot.pending),
      tasks = [...snapshot.tasks];
    const byId = new Map(doc.nodes.map((node) => [node.id, node]));
    const inputs = new Map();
    for (const edge of doc.edges) {
      if (edge.kind === "workflow-step") continue;
      if (!inputs.has(edge.to)) inputs.set(edge.to, []);
      const source = byId.get(edge.from);
      if (source) inputs.get(edge.to).push(source);
    }
    let batch = false;
    for (const node of doc.nodes) {
      const queue = node.workflowState;
      if (node.type === "section" && queue) {
        const ui = board.querySelector('.card[data-id="' + CSS.escape(node.id) + '"] .group-queue');
        const phase = ui?.dataset.phase || queue.phase;
        const active = ["queued", "running"].includes(phase) && !!ui;
        const last = oldPhases.get(node.id);
        if (
          last &&
          last.active &&
          phase === "complete" &&
          queue.completed.length > 1 &&
          !queue.pending.length &&
          !Object.keys(queue.failures || {}).length
        )
          batch = queue.completed;
        if (last?.active)
          for (const card of last.pending) {
            if (queue.failures?.[card]) tasks.push({ id: "queue:" + card, card, status: "failed" });
            else if (queue.completed.includes(card))
              tasks.push({ id: "queue:" + card, card, status: "succeeded" });
          }
        nextPhases.set(node.id, { active, pending: new Set(queue.pending) });
        for (const card of queue.pending) {
          if (phase === "paused") paused.add(card);
          else if (active) waiting.add(card);
        }
      }
      if (!available(node.id)) continue;
      const box = nodes.get(node.id);
      cards.set(node.id, {
        left: box.x * state.k + state.x,
        top: box.y * state.k + state.y,
        width: box.w * state.k,
        height: box.h * state.k,
      });
      if (
        (node.assetPath || node.frameSetInfo) &&
        (node.sourceSnapshot || node.sourceSnapshots?.length) &&
        isCanvasNodeStale(node, inputs.get(node.id) || [])
      )
        stale.add(node.id);
    }
    oldPhases = nextPhases;
    for (const overlay of board.querySelectorAll(".card-state-overlay[data-state]")) {
      const id = overlay.closest(".card")?.dataset.id;
      if (overlay.dataset.state === "loading" && waiting.has(id)) busy.add(id);
      if (
        overlay.dataset.state === "waiting" &&
        overlay.querySelector(".card-state-hint")?.textContent.startsWith("等待上游")
      )
        waiting.add(id);
    }
    const liveTasks = tasks.filter((task) => task.status !== "failed" || !busy.has(task.card));
    const activeCards = new Set(liveTasks.filter((task) => isActive(task.status)).map((task) => task.card));
    for (const card of busy) {
      if (activeCards.has(card)) continue;
      liveTasks.push({ card, id: "queue:" + card, status: "pending", provisional: true });
    }
    return { tasks: liveTasks, edges: doc.edges, stale, paused, waiting, batch };
  }

  function plot(data, now) {
    const use = new Set(),
      iced = new Set(),
      live = new Set(),
      nextRoutes = [];
    const wirePaths = new Map();
    if ((targets.size || data.paused.size || pulses.size || actor?.mode === "boost"))
      for (const path of board.querySelectorAll("#wires path.wire[data-from][data-to]"))
        wirePaths.set(signalId(path.dataset.from, path.dataset.to), path.getAttribute("d"));
    for (const edge of data.edges) {
      const from = cards.get(edge.from),
        to = cards.get(edge.to);
      if (!from || !to) continue;
      const key = signalId(edge.from, edge.to),
        paused = (data.paused.has(edge.to) || data.paused.has(edge.from));
      const moving =
        (targets.has(edge.from) || targets.has(edge.to) || pulses.has(edge.from));
      if (
        !paused &&
        !moving &&
        actor?.route !== key &&
        !(data.waiting.has(edge.to)) &&
        !(targets.size > 1)
      )
        continue;
      const line = wirePaths.get(key);
      if (!line || nextRoutes.length >= 14) continue;
      let route = pathsByKey.get(key);
      if (!route) {
        const element = document.createElementNS("http://www.w3.org/2000/svg", "g");
        for (const tag of ["path", "path", "circle", "circle", "path"])
          element.append(document.createElementNS(element.namespaceURI, tag));
        const [track, shine, spark, halo, ice] = element.children;
        shine.setAttribute("pathLength", "100");
        effects.append(element);
        route = {
          element,
          track,
          shine,
          spark,
          halo,
          ice,
          key,
          from: edge.from,
          to: edge.to,
          born: now,
        };
        pathsByKey.set(key, route);
      }
      if (route.line !== line) {
        route.line = line;
        route.track.setAttribute("d", line);
        route.shine.setAttribute("d", line);
        const length = route.track.getTotalLength();
        route.samples = Array.from({ length: 49 }, (_, index) =>
          route.track.getPointAtLength((length * index) / 48),
        );
        route.ice.setAttribute(
          "d",
          [9, 22, 35, 43]
            .map((index) => {
              const pt = route.samples[index];
              return "M" + pt.x + " " + pt.y + " m-4 0h8m-4 -5v10m-3 -8l6 6m0 -6l-6 6";
            })
            .join(" "),
        );
      }
      if (paused) iced.add(key);
      if (!paused && frozen.has(key)) route.thaw = now;
      route.paused = paused;
      route.flow = moving;
      route.element.setAttribute("class", paused ? "ice" : moving ? "flow" : "quiet");
      use.add(key);
      nextRoutes.push(route);
    }
    for (const [key, item] of pathsByKey)
      if (!use.has(key)) {
        item.element.remove();
        pathsByKey.delete(key);
      }
    frozen = iced;
    routes = nextRoutes;
    for (const id of new Set([
      ...data.stale,
      ...targets.keys(),
      ...pulses.keys(),
      ...routes.map((route) => route.to),
    ])) {
      const box = cards.get(id);
      if (!box || live.size >= 40) continue;
      let mark = marks.get(id);
      if (!mark) {
        const element = document.createElement("div");
        element.className = "signal-card";
        el("rims").append(element);
        mark = { element };
        marks.set(id, mark);
      }
      mark.element.classList.toggle("frosted", data.stale.has(id));
      mark.element.classList.toggle("busy", targets.has(id));
      Object.assign(mark.element.style, {
        left: box.left + "px",
        top: box.top + "px",
        width: box.width + "px",
        height: box.height + "px",
      });
      live.add(id);
    }
    for (const [id, mark] of marks)
      if (!live.has(id)) {
        mark.element.remove();
        marks.delete(id);
      }
  }
  function sample(route, part) {
    const at = clampUnit(part) * 48,
      index = Math.min(47, Math.floor(at)),
      first = route.samples[index],
      last = route.samples[index + 1];
    return {
      left: first.x + (last.x - first.x) * (at - index),
      top: first.y + (last.y - first.y) * (at - index),
    };
  }
  function drawSignals(now) {
    for (const route of routes) {
      if (!route.flow || route.paused) continue;
      const age = (now - route.born) / 1300;
      const part =
        actor?.mode === "boost" && actor.route === route.key
          ? clampUnit((now - actor.started) / 720)
          : age % 1;
      const spot = sample(route, part);
      for (const circle of [route.spark, route.halo]) {
        circle.setAttribute("cx", spot.left);
        circle.setAttribute("cy", spot.top);
      }
      route.shine.style.strokeDashoffset = String(16 - 116 * part);
      if (route.thaw) {
        const progress = clampUnit((now - route.thaw) / 460);
        route.ice.style.opacity = String(1 - progress);
        route.ice.style.transform = "translateY(" + progress ** 2 * 15 + "px)";
        if (progress === 1) {
          route.thaw = 0;
          route.ice.removeAttribute("style");
        }
      }
      if (part > 0.88 && route.last <= 0.88)
        marks.get(route.to)?.element.animate(
          [
            { borderColor: "var(--ray)", boxShadow: "0 0 11px var(--rim)" },
            { borderColor: "transparent", boxShadow: "none" },
          ],
          { duration: 510 },
        );
      route.last = part;
    }
  }
  let squad = new Map(),
    hadFailure = false;
  function watchTasks(scene) {
    if (!snow.enabled || snow.static) return;
    const snapshot = scene.tasks?.() || { pending: [], tasks: [] };
    const now = timeNow();
    cards.clear();
    const data = realScene(scene.doc, snapshot);
    const next = new Map(),
      current = new Map(),
      finished = [];
    for (const item of data.tasks) {
      const last = seen.get(item.id);
      next.set(item.id, item.status);
      if (isActive(item.status) && !data.paused.has(item.card)) {
        current.set(
          item.card,
          targets.get(item.card)?.id === item.id
            ? targets.get(item.card)
            : { ...item, started: now },
        );
      } else if (isActive(last) || (!last && targets.get(item.card)?.id === "queue:" + item.card)) {
        if (
          ["succeeded", "failed"].includes(item.status) &&
          !finished.some((done) => done.card === item.card)
        )
          finished.push(item);
      }
    }
    if (!targets.size && current.size) {
      squad.clear();
      hadFailure = false;
    }
    for (const task of current.values()) {
      if (!task.provisional) squad.set(task.card, "active");
    }
    for (const task of finished) {
      squad.set(task.card, task.status);
      if (task.status === "failed") hadFailure = true;
      else pulses.set(task.card, now);
    }
    for (const [id, start] of pulses) if (now - start > 1600) pulses.delete(id);
    const complete =
      data.batch ||
      (!current.size &&
        finished.length &&
        !hadFailure &&
        squad.size > 1 &&
        [...squad.values()].every((status) => status === "succeeded") &&
        !data.waiting.size);
    const previous = targets;
    targets = current;
    seen = next;
    const busyNow = current.size > 0 || [...oldPhases.values()].some((phase) => phase.active);
    if (working !== busyNow) {
      working = busyNow;
      snow.wake();
    }
    plot(data, now);
    const changed = [...data.stale].filter((id) => !frost.has(id) && cards.has(id));
    frost = data.stale;
    const visible = [...targets.keys()].filter((id) => cards.has(id) && !targets.get(id).provisional);
    if (!visible.length) {
      for (const id of targets.keys()) {
        if (!cards.has(id)) continue;
        visible.push(id);
        break;
      }
    }
    const missed = finished.find((task) => task.status === "failed" && cards.has(task.card));
    const won = finished.find((task) => task.status === "succeeded" && cards.has(task.card));
    const released = routes.find(
      (route) =>
        !route.paused &&
        finished.some((item) => item.card === route.from && item.status === "succeeded") &&
        (targets.has(route.to) || data.waiting.has(route.to)),
    );
    const waiting = routes.find(
      (route) =>
        !route.paused &&
        targets.has(route.from) &&
        data.waiting.has(route.to) &&
        !targets.has(route.to),
    );
    const frozenRoute = routes.find((route) => route.paused);
    function play(mode, card, duration, route) {
      if (mode !== "party") burst.hidden = true;
      clearTimeout(expiry);
      actor = { mode, card, started: now, route: route?.key };
      if (duration) {
        actor.until = now + duration;
        expiry = setTimeout(() => {
          actor = null;
          clearDuty(el("guest"));
          refresh();
          snow.wake();
        }, duration);
      }
      snow.wake();
    }
    if (missed) play("fail", missed.card, 3300);
    else if (
      complete &&
      !missed &&
      !data.stale.size &&
      actor?.mode !== "party"
    ) {
      const members = (Array.isArray(complete) ? complete : [...squad.keys()]).filter((id) =>
        cards.has(id),
      );
      if (members.length) {
        play("party", members.at(-1), 3550);
        actor.members = members.slice(-4);
      }
    } else if (released) play("boost", released.to, 950, released);
    else if (
      actor?.until > now &&
      cards.has(actor.card) &&
      (!actor.route || pathsByKey.has(actor.route))
    ) {
      return;
    } else if (visible.length > 1) {
      const remaining = new Set(visible),
        ordered = [];
      let focus = visible[0];
      while (remaining.size) {
        remaining.delete(focus);
        ordered.push(focus);
        focus =
          routes.find((route) => route.from === focus && remaining.has(route.to))?.to ??
          remaining.values().next().value;
      }
      if (actor?.mode !== "rush" || !visible.includes(actor.card)) play("rush", ordered[0]);
      actor.members = ordered;
    } else if (waiting) {
      if (actor?.mode !== "hang" || actor.route !== waiting.key)
        play("hang", waiting.from, 0, waiting);
    } else if (visible.length) {
      const card = visible[0];
      if (
        actor?.mode !== "solo" ||
        actor.card !== card ||
        previous.get(card)?.id !== current.get(card).id
      ) {
        play("solo", card);
        actor.started = current.get(card).started;
      }
    } else if (frozenRoute && actor?.mode === "hang")
      play("shiver", frozenRoute.from, 1150, frozenRoute);
    else if (changed.length && initialized) play("inspect", changed[0], 2250);
    else if (won) play("cheer", won.card, 1600);
    else if (actor) {
      actor = null;
      clearDuty(el("guest"));
      snow.wake();
    }
    initialized = true;
  }
  function metadataVersion(node) {
    if (node.type === "sequence" || node.type === "animation") {
      return node.frameSetInfo ? "saved-frame-set" : "missing-frame-set";
    }
    if (node.type === "image" || node.type === "video-source") {
      const asset =
        (node.generation?.attemptId || "manual-asset") +
        (node.generation?.uiAtlasPlan
          ? "|uiAtlas:" +
            JSON.stringify([
              node.generation.uiAtlasPlan.bbox.design.sha256,
              node.generation.uiAtlasPlan.bbox.cutSource.sha256,
              node.generation.uiAtlasPlan.grid,
              node.generation.uiAtlasPlan.slots.map((slot) => [
                slot.elementIds,
                slot.state,
                slot.role,
              ]),
            ]) +
            (node.generation.uiAtlasPlan.nativeLayout
              ? "|nativeLayout:" + JSON.stringify(node.generation.uiAtlasPlan.nativeLayout)
              : "")
          : "");
      return node.uiRecognition &&
        !node.uiRecognition.optional &&
        node.uiRecognition.inputRole !== "design"
        ? asset +
            "|recognition:" +
            (node.uiRecognition.enabled ? node.uiRecognition.selectedId || "pending" : "off")
        : asset;
    }
    return "unsupported";
  }
  function canvasNodeVersion(node) {
    if (!node) return void 0;
    const version = [node.type, node.assetPath || "missing-asset", metadataVersion(node)].join("|");
    return node.assetVersion && node.assetVersion.path === node.assetPath
      ? version + "|content:" + node.assetVersion.version
      : version;
  }

  function isCanvasSourceCurrent(snapshot, source) {
    if (!snapshot || !source || snapshot.nodeId !== source.id) return false;
    return snapshot.version === canvasNodeVersion(source);
  }
  function isCanvasNodeStale(node, source) {
    if (Array.isArray(source)) {
      const snapshots = node.sourceSnapshots?.length
        ? node.sourceSnapshots
        : node.sourceSnapshot
          ? [node.sourceSnapshot]
          : [];
      if (node.sourceSnapshots?.length && snapshots.length !== source.length) return true;
      return snapshots.some(
        (snapshot) =>
          !isCanvasSourceCurrent(
            snapshot,
            source.find((item) => item.id === snapshot.nodeId),
          ),
      );
    }
    return Boolean(node.sourceSnapshot) && !isCanvasSourceCurrent(node.sourceSnapshot, source);
  }
  function layout() {
    pendingFrame = 0;
    if (!snow.enabled) return;
    const scene = readScene();
    if (!scene.doc) return;
    const doc = scene.doc;
    const switched = canvasId !== doc.id;
    if (switched) {
      clearBalls();
      working = exporting = false;
      canvasId = doc.id;
      clearActor();
      seen.clear();
      oldPhases.clear();
      squad.clear();
      frost.clear();
      initialized = false;
      snow.reset();
      nodes.clear();
    }
    const next = new Map();
    let added,
      geometry = switched,
      hasSequence = false;
    for (const item of doc.nodes) {
      if (item.type === "section" || !(item.width > 0 && item.height > 0)) continue;
      const old = nodes.get(item.id);
      if (
        !old ||
        old.x !== item.x ||
        old.y !== item.y ||
        old.w !== item.width ||
        old.h !== item.height
      )
        geometry = true;
      if (item.type === "sequence") hasSequence = true;
      const node = old ?? { id: item.id };
      if (!old && !switched) added = node;
      Object.assign(node, {
        x: item.x,
        y: item.y,
        w: item.width,
        h: item.height,
      });
      next.set(node.id, node);
    }
    geometry ||= nodes.size !== next.size;
    nodes = next;
    const view = doc.viewport;
    state = {
      x: view.x,
      y: view.y,
      k: view.scale,
      width: board.clientWidth,
      height: board.clientHeight,
    };
    watchTasks(scene);
    const firstSequence = hasSequence && !sequencePresent;
    sequencePresent = hasSequence;
    if (!snow.static && (hasSequence || balls.size)) {
      for (const [id, row] of balls)
        if (!nodes.has(id)) {
          row.remove();
          balls.delete(id);
        } else {
          const detached = !row.isConnected;
          if (detached) el("caps").append(row);
          if (geometry || detached) positionBalls(id, row);
        }
      if (firstSequence || (hasSequence && geometry))
        for (const meter of board.querySelectorAll(".sequence-progress progress")) {
          const card = meter.closest(".card[data-id]");
          if (card) frameProgress(card);
        }
    }
    el("caps").style.transform =
      "translate(" + view.x + "px," + view.y + "px) scale(" + view.scale + ")";
    const paths = [];
    for (const edge of doc.edges) {
      const source = nodes.get(edge.from),
        target = nodes.get(edge.to);
      if (!source || !target) continue;
      paths.push({
        source: source.id,
        target: target.id,
        left: source.x,
        top: source.y,
        start: { x: source.x + source.w, y: source.y + source.h / 2 },
        end: { x: target.x, y: target.y + target.h / 2 },
        bend: 40,
      });
    }
    snow.tracks(paths);
    snow.layout([...nodes.values()], state, !geometry);
    if (added && nodes.size && visibleCard(added)) snow.arrive(added);
  }

  function performancePose(guest, size, home, surface) {
    snow.poseHit(null);
    if (!actor) return false;
    const now = timeNow(),
      age = (now - actor.started) / 1000,
      box = cards.get(actor.card);
    if (!box) return false;
    const mode = actor.mode;
    if (mode !== "party") burst.hidden = true;
    let row = 2,
      turn = 0,
      flip = 1,
      squash = 1,
      symbol = "",
      hide = 0,
      pose = mode;
    const scale = Math.min(1, Math.max(0.65, box.width / 130));
    const pin = (card) => ({
      left: Math.max(20, Math.min(state.width - 20, card.left + card.width / 2)),
      top: card.top - 2,
    });
    let { left, top } = pin(box);
    function between(first, last, fraction, lift = 0) {
      const portion = clampUnit(fraction);
      left = first.left + (last.left - first.left) * portion;
      top = first.top + (last.top - first.top) * portion - Math.sin(portion * Math.PI) * lift;
      flip = first.left < last.left ? 1 : -1;
    }
    const route = pathsByKey.get(actor.route);
    if (mode === "rush") {
      const group = actor.members,
        period = Math.max(0.68, 1.42 - group.length * 0.13),
        cycle = age / period,
        step = Math.floor(cycle),
        part = cycle - step;
      const index = step % (2 * group.length - 2),
        source = Math.min(index, 2 * group.length - 2 - index),
        target = source + (index >= group.length - 1 ? -1 : 1);
      const first = group[source],
        last = group[target],
        out = cards.get(first),
        into = cards.get(last);
      const way = pathsByKey.get(signalId(first, last)) || pathsByKey.get(signalId(last, first));
      if (!out || !into) return false;
      const progress = smooth((part - 0.04) / 0.87);
      if (way) {
        const forward = way.from === first;
        const at = (amount) => sample(way, forward ? amount : 1 - amount);
        const edge = 0.23;
        if (progress < edge) between(pin(out), at(0), progress / edge, 16);
        else if (progress > 1 - edge) between(at(1), pin(into), (progress - 1 + edge) / edge, 17);
        else {
          const point = at((progress - edge) / (1 - 2 * edge));
          left = point.left;
          top = point.top;
          flip = forward ? 1 : -1;
        }
      } else between(pin(out), pin(into), progress, 34);
      turn = progress * Math.PI * (4) * (out.left < into.left ? 1 : -1);
      squash = 1 - (0.32) * Math.sin(Math.PI * clampUnit((part - 0.85) / 0.15));
      if (part > 0.86 && step % 3 === 1) {
        symbol = "!";
        left += Math.sin((part - 0.86) * 24) * 9 * flip;
        turn -= 0.32 * flip;
      }
    } else if (mode === "solo") {
      const patience = 7,
        nap = 21;
      const swing = Math.min(box.width * 0.34, 98),
        span = Math.min(age, patience) / 1.55;
      left += Math.sin(span * Math.PI * (1)) * swing;
      if (age < patience) {
        turn = span * 2 * Math.PI;
        top -= Math.abs(Math.sin(age * 7)) * 10;
        pose = "roll";
      } else if (age < nap) {
        row = 1;
        turn = Math.sin(age * 2.7) * 0.13;
        pose = "wait";
        symbol = age % 3 < 1.5 ? "···" : "";
      } else {
        pose = "sleep";
        row = 0;
        turn = -0.22;
        squash = 0.61 + Math.sin(age * 2.1) * 0.055;
        symbol = "z Z";
        top += 2;
      }
    } else if (mode === "fail") {
      row = 1;
      symbol = age < 2.32 ? "?" : "";
      turn = age > 0.5 ? -0.13 : 0;
      hide = smooth((age - 2) / 0.94);
      top += hide * size * scale * 0.78;
    } else if (mode === "party") {
      const points = actor.members
        .map((id) => cards.get(id))
        .filter(Boolean)
        .map(pin);
      const count = points.length,
        phase = clampUnit(age / 1.78) * count,
        index = Math.min(count - 1, Math.floor(phase));
      const finish = { left: home, top: state.height - surface(home) + 3 };
      between(
        points[index],
        points[index + 1] || finish,
        smooth((phase - index - 0.27) / 0.73),
        26,
      );
      row = age < 1.78 ? 1 : 4;
      symbol = age < 1.78 && phase - index < 0.34 ? "✓" : "";
      if (age > 1.78) {
        top -= Math.abs(Math.sin((age - 1.78) * 6)) * 10;
      }
      if (age > 0.96) fireworks((age - 0.96) * 1.56, home);
    } else if (mode === "inspect") {
      row = age < 0.85 ? 2 : 1;
      left += Math.min(82, box.width * 0.34) * (smooth(age / 0.85) - 1);
      turn = Math.sin(age * 3) * 0.17;
      if (age > 0.82) symbol = "⌕";
    } else if (route) {
      const progress = mode === "boost" ? 0.5 + 0.5 * smooth(age / (0.72)) : 0.5;
      const spot = sample(route, progress);
      row = mode === "boost" ? 4 : 3;
      left = spot.left;
      top = spot.top + size * scale * 0.65;
      turn = mode === "shiver" ? Math.sin(age * (46)) * 0.11 : Math.sin(age * (4)) * 0.3;
      if (mode === "boost") {
        const vault = smooth((age - 0.48) / 0.4);
        between({ left, top }, pin(box), vault, 15);
        turn = age < 0.7 ? -0.36 : 0;
      }
      if (mode === "shiver") symbol = "❄";
    } else if (mode === "cheer") {
      row = 4;
      symbol = age < 0.35 ? "!" : "✦";
      squash = 1 - (0.34) * Math.sin(clampUnit(age / 0.18) * Math.PI);
      top -= Math.abs(Math.sin(Math.max(0, age - 0.14) * 6.6)) * Math.max(0, 1 - age / 1.48) * 34;
    }
    if (guest.dataset.duty !== pose) guest.dataset.duty = pose;
    guest.classList.add("away");
    guest.style.backgroundPosition =
      (-Math.floor(age * (pose === "sleep" ? 2 : 11)) % 8) * size + "px " + -row * size + "px";
    guest.style.clipPath = hide ? "inset(0 0 " + hide * 83 + "% 0)" : "";
    guest.style.transform =
      "translate(" +
      Math.round(left - size / 2) +
      "px," +
      Math.round(top - state.height) +
      "px) scale(" +
      scale * flip +
      "," +
      scale * squash +
      ") translateY(-" +
      size * 0.42 +
      "px) rotate(" +
      turn +
      "rad) translateY(" +
      size * 0.42 +
      "px)";
    if (emblem.textContent !== symbol) emblem.textContent = symbol;
    if (symbol)
      emblem.style.transform =
        "translate(" +
        Math.round(left + (pose === "sleep" ? 13 : -6)) +
        "px," +
        Math.round(top - size * scale * squash - 14 + Math.sin(age * 4) * 2) +
        "px)";
    snow.poseHit({
      left,
      feet: state.height - top,
      width: size * scale,
      height: size * scale * Math.max(0.6, squash),
    });
    return true;
  }
  function fireworks(age, guestLeft) {
    if (age >= 3.87) {
      burst.hidden = true;
      return;
    }
    const detailLoss = snow.detailLoss;
    const width = Math.min(state.width, 294);
    if (burst.width !== width || burst.height !== 174) {
      burst.width = width;
      burst.height = 174;
    }
    burst.hidden = false;
    burst.style.left = (Math.max(0, guestLeft - width + 12)) + "px";
    burst.style.top = (state.height - 196) + "px";
    const ink = burst.getContext("2d");
    ink.clearRect(0, 0, width, burst.height);
    const day = stage.dataset.theme === "light";
    const scale = Math.min(1, width / 430);
    const glint = (left, top, arm, color) => {
      const across = Math.round(left), down = Math.round(top);
      ink.fillStyle = color;
      ink.fillRect(across - arm, down, arm * 2 + 2, 2);
      ink.fillRect(across, down - arm, 2, arm * 2 + 2);
    };
    function bloom(delay, origin, center, altitude, radius, color, edge, finale = false) {
      const time = age - delay;
      const lift = finale ? 0.67 : 0.53;
      const life = finale ? 1.91 : 1.7;
      if (time < 0 || time >= lift + life) return;
      const left = width * center;
      const launch = width * origin;
      const floor = 152;
      const hot = day ? color : "#fff8db";
      for (let step = 12; step >= 0; step--) {
        const travel = (time - step * 0.022) / lift;
        if (travel < 0 || travel >= 1) continue;
        const across = launch + (left - launch) * travel;
        const down = altitude + (floor - altitude) * (1 - travel) ** 1.7;
        ink.globalAlpha = (1 - step / 13) ** 1.5;
        glint(across + Math.sin(step * 3.9) * step * 0.24, down, step ? 0 : 2, step ? color : hot);
      }
      if (time < lift) return;
      const part = (time - lift) / life;
      const reach = radius * scale;
      const glow = ink.createRadialGradient(left, altitude, 0, left, altitude, reach);
      glow.addColorStop(0, color);
      glow.addColorStop(1, color + "00");
      ink.globalAlpha = (day ? 0.26 : 0.55) * (1 - part) ** 3;
      ink.fillStyle = glow;
      ink.fillRect(left - reach, altitude - reach, 2 * reach, 2 * reach);
      const count = (finale ? 36 : 24) >> detailLoss;
      const trail = 8 >> detailLoss;
      for (let index = 0; index < count; index++) {
        const seed = Math.sin(index * 42.13 + delay * 27);
        const angle = (index * 2 * Math.PI) / count + delay + seed * 0.052;
        const speed = reach * ((index % 3 === 0 ? 0.59 : 0.94) + 0.1 * seed);
        const across = Math.cos(angle) * speed, down = Math.sin(angle) * speed;
        const fade = 1 - smooth((part - 0.42 - seed * 0.14) / 0.43);
        if (fade <= 0) continue;
        for (let step = trail - 1; step >= 0; step--) {
          const phase = part - (step << detailLoss) * (0.011 + part * 0.024);
          if (phase < 0) continue;
          const travel = 1 - (1 - phase) ** 4;
          const pixelX = left + across * travel + seed * phase * 6;
          const pixelY = altitude + down * travel + phase * phase * (39 + 9 * seed);
          ink.globalAlpha = fade * (1 - step / trail);
          if (!step && !day && index % 2 === 0) {
            ink.fillStyle = color;
            ink.globalAlpha = fade * 0.12;
            ink.fillRect(Math.round(pixelX) - 2, Math.round(pixelY) - 2, 6, 6);
            ink.globalAlpha = fade;
          }
          ink.fillStyle = step > 3 ? edge : color;
          ink.fillRect(Math.round(pixelX), Math.round(pixelY), 2, 2);
          if (!step && index % 3 === 0) {
            const sparkle = Math.max(0, Math.sin(phase * 13 + index));
            glint(pixelX, pixelY, Math.round(2 * sparkle), day ? edge : hot);
          }
        }
      }
      if (finale && part > 0.08 && part < 0.8) {
        const open = smooth((part - 0.08) / 0.32);
        const arm = (5 + 17 * open) * scale;
        const middle = altitude + part ** 2 * 22;
        ink.globalAlpha = open * (1 - smooth((part - 0.46) / 0.34));
        ink.strokeStyle = day ? "#079899" : "#bcffff";
        ink.lineWidth = 2;
        ink.beginPath();
        for (let spoke = 0; spoke < 6; spoke++) {
          const angle = spoke * Math.PI / 3 + (part - 0.4) * 0.46;
          const across = Math.sin(angle) * arm, down = Math.cos(angle) * arm;
          ink.moveTo(left, middle);
          ink.lineTo(left + across, middle + down);
          for (const side of [-1, 1]) {
            ink.moveTo(left + across * 0.51, middle + down * 0.51);
            ink.lineTo(left + across * 0.72 + down * side * 0.23,
              middle + down * 0.72 - across * side * 0.23);
          }
        }
        ink.stroke();
        glint(left - 1, middle - 1, 2, hot);
      }
      ink.globalAlpha = 1 - smooth(part / 0.32);
      glint(left, altitude, Math.round((finale ? 8 : 5) * ink.globalAlpha), hot);
    }
    bloom(0.12, 0.18, 0.28, 89, 42, day ? "#05988e" : "#69ffdc", day ? "#087797" : "#36baff");
    bloom(0.57, 0.72, 0.63, 81, 39, day ? "#ea5078" : "#ff939b", day ? "#ad325d" : "#fc658f");
    bloom(1.29, 0.5, 0.47, 71, 59, day ? "#f09615" : "#ffe587", day ? "#ca5913" : "#ff9038", true);
    ink.globalAlpha = 1;
  }
  function clearDuty(guest, trip) {
    if (!guest.dataset.duty) return;
    burst.hidden = true;
    emblem.textContent = "";
    delete guest.dataset.duty;
    if (!trip) {
      guest.style.removeProperty("clip-path");
      guest.classList.remove("away");
    }
  }
  function point(event) {
    const box = board.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  listen(
    board,
    "pointerdown",
    (event) => {
      if (
        !snow.enabled ||
        drag?.type === "guest" ||
        event.button !== 0 ||
        !event.isPrimary ||
        event.composedPath().includes(host) ||
        readScene().panning
      )
        return;
      if (event.target.closest("button,textarea,input,select,a,[contenteditable]:not([contenteditable=false]),[role=button],.wire-controls,#selection-menu,#selection-toolbar,#template-flow")) return;
      const card = event.target.closest(".card");
      const pos = point(event);
      const target = snow.hit(pos);
      if (target === "guest" && snow.grabGuest(pos.x, pos.y, event.timeStamp)) {
        event.preventDefault();
        event.stopPropagation();
        board.setPointerCapture(event.pointerId);
        drag = {
          type: "guest",
          pointer: event.pointerId,
          origin: pos,
          moved: false,
        };
        return;
      }
      if (!card) {
        if (
          target &&
          [board, document.getElementById("world"), document.getElementById("wires")].includes(
            event.target,
          )
        )
          drag = { target, pos };
        return;
      }
      drag = {
        id: card.dataset.id,
        pointer: event.pointerId,
        nodes: [card.dataset.id],
        track: [{ ...pos, time: event.timeStamp }],
        swing: { peak: pos, time: event.timeStamp, sign: 0, legs: 0 },
      };
    },
    true,
  );
  listen(board, "pointermove", (event) => {
    if (!drag || !event.isPrimary) return;
    const pos = point(event);
    if (drag.target) {
      if (Math.hypot(pos.x - drag.pos.x, pos.y - drag.pos.y) > 5) drag = null;
      return;
    }
    if (drag.type === "guest") {
      if (event.pointerId !== drag.pointer) return;
      if (Math.hypot(pos.x - drag.origin.x, pos.y - drag.origin.y) >= 3)
        drag.moved = true;
      if (drag.moved) snow.moveGuest(pos.x, pos.y, event.timeStamp);
      return;
    }
    const moving = readScene().moving;
    if (moving !== drag.id) return;
    measureSwing(drag, pos, event.timeStamp);
    measureThrow(drag, pos, event.timeStamp);
  });
  function stop(event) {
    const move = drag;
    if (move?.pointer != null && event.type !== "blur" && event.pointerId !== move.pointer) return;
    drag = null;
    if (!move) return;
    clearTimeout(move.stopTimer);
    if (event.type !== "pointerup") {
      if (move.type === "guest") snow.cancelGuest();
      snow.cancelCharge();
      return;
    }
    if (move.type === "guest") {
      if (!move.moved) {
        snow.gesture(null);
        snow.tap("guest", move.origin.x);
      } else {
        const end = point(event);
        snow.releaseGuest(end.x, end.y, event.timeStamp);
      }
    } else if (move.target) snow.tap(move.target, move.pos.x);
    else if (
      !snow.releaseStorm(move.id) &&
      move.kick &&
      event.timeStamp - move.kick.time < 135
    )
      releaseSnow(move, event);
  }
  listen(window, "pointerup", stop, true);
  listen(window, "pointercancel", stop, true);
  listen(board, "lostpointercapture", (event) => {
    if (drag?.type === "guest" && event.target === board) stop(event);
  });
  listen(window, "blur", stop);
  cleanup(() => {
    cancelAnimationFrame(pendingFrame);
    clearTimeout(expiry);
    clearTimeout(drag?.stopTimer);
  });
  const boardObserver = new MutationObserver((entries) => {
      if (sequencePresent && snow.enabled && !snow.static) {
        const touched = new Set();
        for (const entry of entries) {
          const card = entry.target.closest?.(".card.sequence");
          if (card) touched.add(card);
          if (entry.target.id === "world")
            for (const item of entry.addedNodes)
              if (item.matches?.(".card.sequence")) touched.add(item);
        }
        for (const card of touched) if (card.isConnected) frameProgress(card);
      }
      if (
        entries.some(
          (record) =>
            (!record.target.matches?.("[data-elapsed]") &&
              record.target.closest?.(".group-queue,.card-state-overlay,.generation-status")) ||
            [...record.addedNodes, ...record.removedNodes].some((item) =>
              item.matches?.(".card-state-overlay,.group-queue,.generation-status,.card"),
            ),
        )
      )
        refresh();
    });
  function watchBoard() {
    boardObserver.disconnect();
    if (snow.enabled) boardObserver.observe(board, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state", "data-phase", "aria-busy"],
    });
  }
  watchBoard();
  cleanup(() => boardObserver.disconnect());
  const marquee = document.getElementById("marquee");
  if (marquee)
    observe(
      new MutationObserver(() => {
        if (snow.enabled) snow.selectBox(marquee);
      }),
      marquee,
      { attributes: true, attributeFilter: ["style", "hidden"] },
    );
  listen(document, "visibilitychange", () => {
    if (document.hidden) {
      exporting = false;
      sequencePresent = false;
      clearBalls();
    } else refresh();
  });
  night();
  syncSwitch();
  snow.resize(board.clientWidth, board.clientHeight);
  layout();
  return {
    refresh,
    setEnabled,
    get enabled() {
      return snow.enabled;
    },
  };
  ${gestureSource}
}`;
