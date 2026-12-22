import { snowSource } from './snow.js';
import { gestureSource } from './gestures.js';
import { winterMarkup } from './scene.js';

export const winterSource = `function mountWinter(board, readScene, host, listen, observe, cleanup, enabled, preview) {
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = ${JSON.stringify(winterMarkup)};
  const el = (id) => root.getElementById(id);
  const stage = el("stage");

  const features = {
    画布操作: { wind: "平移起风", arrival: "新卡探头", freeze: "框选装傻" },
    工作环境: {
      smoke: "忙碌烟云",
      sequence: "进度雪球",
      parcel: "导出送件",
      returning: "离开又回来",
    },
    任务与连线: {
      rush: "多任务奔忙",
      solo: "久等睡着",
      cheer: "成功欢呼",
      fail: "失败藏雪",
      party: "批量烟花",
      flow: "连线流光",
      hang: "吊线接力",
      ice: "暂停结冰",
      inspect: "过期结霜",
    },
    雪景互动: {
      throw: "轻甩抖雪",
      storm: "狂晃引雷",
      rainbow: "白昼彩虹",
      ride: "上索道",
      dig: "挖雪填坑",
      build: "堆雪人",
    },
  };
  const storageKey = "maker-winter:eggs:1";
  let disabled = [];
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (!preview && Array.isArray(saved)) disabled = saved;
  } catch {}
  const flags = Object.create(null);
  const options = document.createElement("div"),
    gear = document.createElement("button");
  options.id = "eggs";
  options.hidden = true;
  gear.id = "tune";
  gear.type = "button";
  gear.textContent = "彩蛋";
  gear.setAttribute("aria-expanded", "false");
  gear.setAttribute("aria-controls", "eggs");
  el("bar").append(options, gear);
  const parcel = document.createElement("div");
  parcel.id = "parcel";
  parcel.hidden = true;
  el("guest").before(parcel);
  let working = false,
    exporting = false,
    sequencePresent = false;
  const balls = new Map();
  function panel(open) {
    options.hidden = !open;
    gear.setAttribute("aria-expanded", String(open));
    if (open) el("playbill").hidden = true;
  }
  gear.onclick = () => panel(options.hidden);
  listen(
    board,
    "pointerdown",
    (event) => {
      if (
        !options.hidden &&
        !event.composedPath().includes(options) &&
        !event.composedPath().includes(gear)
      )
        panel(false);
    },
    true,
  );
  options.onkeydown = (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      panel(false);
      gear.focus();
    }
  };
  options.onwheel = (event) => event.stopPropagation();
  const hint = document.createElement("small");
  options.append(hint);
  for (const [group, entries] of Object.entries(features)) {
    const title = document.createElement("strong");
    title.textContent = group;
    options.append(title);
    for (const [name, caption] of Object.entries(entries)) {
      if (preview) {
        flags[name] = name === preview.name || name === "flow" ||
          (preview.task && (!preview.single || name === "hang" || name === "solo"));
        continue;
      }
      const row = document.createElement("div"),
        play = document.createElement("button"),
        control = document.createElement("input");
      play.type = "button";
      play.dataset.show = name;
      play.textContent = caption;
      play.setAttribute("aria-label", "试演" + caption);
      play.onclick = () => startShow(name, caption);
      control.type = "checkbox";
      control.setAttribute("aria-label", "启用" + caption);
      control.name = name;
      flags[name] = control.checked = !disabled.includes(name);
      row.append(play, control);
      options.append(row);
      control.onchange = () => {
        flags[name] = control.checked;
        try {
          localStorage.setItem(
            storageKey,
            JSON.stringify(Object.keys(flags).filter((key) => !flags[key])),
          );
        } catch {}
        if (!flags[name]) {
          if (name === "sequence") clearBalls();
          if (name === "parcel") exporting = false;
          if (
            name === actor?.mode ||
            (name === "hang" && actor?.mode === "boost") ||
            (name === "ice" && actor?.mode === "shiver")
          ) {
            clearTimeout(expiry);
            actor = null;
            clearDuty(el("guest"));
          }
          snow.disable(name);
        }
        if (name === "sequence" && flags.sequence) sequencePresent = false;
        syncButtons();
        label();
        refresh();
      };
    }
  }
  function clearBalls() {
    for (const row of balls.values()) row.remove();
    balls.clear();
  }
  function frameProgress(card) {
    const id = card.dataset.id;
    if (!id || !flags.sequence || snow.static || !snow.enabled || document.hidden) return;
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
        if (!flags.parcel || !snow.enabled || snow.static || document.hidden) return;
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
  if (!enabled) snow.enabled = false;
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
  function syncButtons() {
    hint.textContent = snow.static ? "减弱动态已开启 · 暂停试演" : "点名称试演 · 右侧开关控制日常触发";
    for (const button of options.querySelectorAll("button")) button.disabled = snow.static;
    stage.classList.toggle("winter", snow.enabled);
    stage.hidden = !snow.enabled;
    el("switch").textContent = snow.enabled ? "❄ 飘雪 · 开" : "❄ 飘雪 · 关";
    for (const key of ["audition", "ride"]) el(key).disabled = !snow.enabled || snow.static;
  }

  let showcase = null,

    expiry,
    showTimer,
    performanceStart = 0,
    episode = null;
  let routes = [],
    frost = new Set(),
    oldPhases = new Map(),
    targets = new Map(),
    initialized = false,
    frozen = new Set(),
    pulses = new Map();
  const audition = el("audition"),
    menu = el("playbill"),
    set = el("rehearsal"),
    effects = el("signals"),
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

  const trials = ["忙不过来", "等到睡着", "钻进雪里", "冰封接力"];
  function label() {
    const caption = showcase ? "结束试演" : "任务剧场";
    if (audition.textContent !== caption) audition.textContent = caption;
    audition.disabled = !showcase && (!snow.enabled || snow.static || !!actor);
    if (audition.disabled) menu.hidden = true;
    el("ride").disabled = !flags.ride || !snow.enabled || snow.static || !!actor || !!showcase;
  }
  function clearActor() {
    clearTimeout(expiry);
    clearTimeout(showTimer);
    actor = episode = null;
    set.hidden = menu.hidden = true;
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
    label();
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
    closeShow();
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
    snow.enabled = !snow.enabled;
    watchBoard();
    syncButtons();
    refresh();
  };
  el("ride").onclick = () => {
    if (flags.ride && !actor) snow.ride(readScene().selection);
  };
  if (!preview) {

    for (const type of ["pointerdown", "click", "dblclick", "contextmenu", "wheel", "keydown"])
      root.addEventListener(type, (event) => {
        if (event.type === "keydown" && event.key === "Escape" && showcase) closeShow();
        event.stopPropagation();
      });
  }
  audition.onclick = () => {
    panel(false);
    if (showcase) closeShow();

    else menu.hidden = !menu.hidden;
  };
  for (const [index, name] of trials.entries()) {
    const choice = document.createElement("button");
    choice.textContent = name;
    choice.onclick = () => startShow(index);
    menu.append(choice);
  }
  function closeShow() {
    if (!showcase) return;
    const current = showcase;
    showcase = null;
    for (const dispose of current.disposers) dispose();
    current.screen.remove();
    host.style.zIndex = current.previousLayer;
    label();
  }
  function startShow(name, caption = trials[name]) {
    if (snow.static || document.hidden) return;
    panel(false);
    menu.hidden = true;
    closeShow();
    const single = typeof name === "string";
    const task = !single || Object.hasOwn(features.任务与连线, name);
    const screen = document.createElement("div");
    screen.id = "showcase";
    screen.tabIndex = -1;
    screen.dataset.show = name;
    screen.classList.toggle("tasks", task);
    el("bar").before(screen);
    const disposers = [];
    showcase = { screen, disposers, previousLayer: host.style.zIndex };
    host.style.zIndex = "22";
    screen.focus({ preventScroll: true });
    const done = () => {
      if (showcase?.screen !== screen) return;
      const fade = screen.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, fill: "forwards" });
      fade.onfinish = () => {
        if (showcase?.screen === screen) closeShow();
      };
    };
    const scene = { doc: { id: "sample", nodes: [], edges: [], viewport: { x: 0, y: 0, scale: 1 } } };
    const noop = () => {};
    try {
      mountWinter(screen, () => scene, screen, noop, noop, (fn) => disposers.push(fn), true,
        { name, caption, task, single, done });
      screen.animate([{ opacity: 0, translate: "0 6px" }, { opacity: 1, translate: "0 0" }],
        { duration: 260, easing: "ease-out" });
    } catch (error) {
      closeShow();
      throw error;
    }
    label();
  }
  function rehearsal(now) {
    const elapsed = (now - performanceStart) / 1000;
    const scripts = {
      0: [[0, "一起开工", "rrr"], [7.6, "再检查一遍", "rss"], [9.2, "全部完成", "sss"], [13.5]],
      1: [
        [0, "马上就好…", "r--"],
        [2.8, "再等一会儿", "r--"],
        [5, "睡着了…", "r--"],
        [7.6, "有结果啦！", "s--"],
        [10.3],
      ],
      2: [[0, "处理中", "-r-"], [2.9, "没成功…", "-f-"], [6.6]],
      3: [
        [0, "等待上游", "rww"],
        [2.6, "工作流暂停", "ppp"],
        [5.1, "继续执行", "rww"],
        [6.8, "上游完成", "srw"],
        [9.6, "传到下一张", "ssr"],
        [12.2, "来源发生变化", "ssx"],
        [15.2],
      ],
      rush: [[0, "一起开工", "rrr"], [7.6]],
      cheer: [[0, "处理中", "-r-"], [1.9, "完成啦！", "-s-"], [4.7]],
      party: [[0, "最后一张", "ssr"], [2, "全部完成", "sss"], [6.3]],
      flow: [[0, "传输中", "-r-"], [4.8]],
      hang: [[0, "等待上游", "rww"], [2.2, "接力", "srw"], [5, "传到下一张", "ssr"], [7.1]],
      ice: [[0, "等待上游", "rww"], [1.7, "暂停", "ppp"], [4.5, "解冻", "rww"], [6.6]],
      inspect: [[0, "核对来源", "ssr"], [1.6, "来源更新", "ssx"], [4.9]],
    };
    const frames = scripts[episode.index];
    const step = frames.findLast((frame) => frame[0] <= elapsed);
    if (!step?.[1]) {
      preview.done();
      return null;
    }
    clearTimeout(showTimer);
    showTimer = setTimeout(
      refresh,
      Math.max(10, (frames[frames.indexOf(step) + 1][0] - elapsed) * 1000 + 5),
    );
    const title = el("scene-title");
    if (title.textContent !== step[1]) title.textContent = step[1];
    const width = state.width, left = 0, top = 0;
    Object.assign(set.style, { width: width + "px", left: left + "px", top: top + "px" });
    const edges = [],
      tasks = [],
      paused = new Set(),
      stale = new Set(),
      waiting = new Set();
    Array.from(step[2]).forEach((flag, index) => {
      const id = "demo" + index,
        item = el(id),
        box = {
          left: left + width * (0.08 + 0.32 * index),
          top: top + 122 + (index === 1 ? 31 : 0),
          width: width * 0.2,
          height: 62,
        };
      cards.set(id, box);
      item.dataset.status = flag;
      item.lastElementChild.textContent = {
        r: "处理中",
        s: "完成",
        f: "失败",
        p: "暂停",
        w: "等待",
        x: "待更新",
        "-": "待机",
      }[flag];
      if (index) edges.push({ from: "demo" + (index - 1), to: id });
      if (flag === "p") paused.add(id);
      if (flag === "w") waiting.add(id);
      if (flag === "x") stale.add(id);
      if ("rsf".includes(flag))
        tasks.push({ card: id, id, status: { r: "running", s: "succeeded", f: "failed" }[flag] });
    });
    return {
      tasks,
      edges,
      paused,
      stale,
      waiting,
      batch: step[2] === "sss" && (episode.index === 0 || episode.index === "party"),
    };
  }
  snow.onchange = () => {
    if (snow.static) {
      closeShow();
      clearActor();
      clearBalls();
      sequencePresent = false;
      working = exporting = false;
    }
    syncButtons();
    if (!preview) refresh();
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
    if (!episode && (targets.size || data.paused.size || pulses.size || actor?.mode === "boost"))
      for (const path of board.querySelectorAll("#wires path.wire[data-from][data-to]"))
        wirePaths.set(signalId(path.dataset.from, path.dataset.to), path.getAttribute("d"));
    for (const edge of data.edges) {
      const from = cards.get(edge.from),
        to = cards.get(edge.to);
      if (!from || !to) continue;
      const key = signalId(edge.from, edge.to),
        paused = flags.ice && (data.paused.has(edge.to) || data.paused.has(edge.from));
      const moving =
        flags.flow && (targets.has(edge.from) || targets.has(edge.to) || pulses.has(edge.from));
      if (
        !episode &&
        !paused &&
        !moving &&
        actor?.route !== key &&
        !(flags.hang && data.waiting.has(edge.to)) &&
        !(flags.rush && targets.size > 1)
      )
        continue;
      const start = from.left + from.width,
        end = to.left,
        mid = (start + end) / 2;
      const line = episode
        ? "M" +
          start +
          " " +
          (from.top + 31) +
          " C" +
          mid +
          " " +
          (from.top + 31) +
          " " +
          mid +
          " " +
          (to.top + 31) +
          " " +
          end +
          " " +
          (to.top + 31)
        : wirePaths.get(key);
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
    if (showcase && (snapshot.pending.length || snapshot.tasks.some((task) => isActive(task.status)) ||
        board.querySelector('.group-queue[data-phase="running"]'))) closeShow();
    const now = timeNow();
    if (!episode) cards.clear();
    const data = episode ? rehearsal(now) : realScene(scene.doc, snapshot);
    if (!data) return;
    if (!flags.inspect) data.stale.clear();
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
      actor = { mode, card, started: now, route: route?.key, from: episode && actor?.last };
      if (duration && !episode) {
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
    if (flags.fail && missed) play("fail", missed.card, 3300);
    else if (
      flags.party &&
      complete &&
      !missed &&
      (!episode || data.batch) &&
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
    } else if (flags.hang && released) play("boost", released.to, 950, released);
    else if (
      actor?.until > now &&
      cards.has(actor.card) &&
      (!actor.route || pathsByKey.has(actor.route))
    ) {
      label();
      return;
    } else if (flags.rush && visible.length > 1) {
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
    } else if (flags.hang && waiting) {
      if (actor?.mode !== "hang" || actor.route !== waiting.key)
        play("hang", waiting.from, 0, waiting);
    } else if (flags.solo && visible.length) {
      const card = visible[0];
      if (
        actor?.mode !== "solo" ||
        actor.card !== card ||
        previous.get(card)?.id !== current.get(card).id
      ) {
        play("solo", card);
        if (!episode) actor.started = current.get(card).started;
      }
    } else if (flags.ice && frozenRoute && actor?.mode === "hang")
      play("shiver", frozenRoute.from, 1150, frozenRoute);
    else if (changed.length && (episode || initialized)) play("inspect", changed[0], 2250);
    else if (flags.cheer && won && (!episode || episode.index !== 3)) play("cheer", won.card, 1600);
    else if (actor) {
      actor = null;
      clearDuty(el("guest"));
      snow.wake();
    }
    initialized = true;
    label();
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
      closeShow();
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
      if (!old && !switched && flags.arrival) added = node;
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
    if (el("audition").textContent.startsWith("请") && [...nodes.values()].some(visibleCard))
      el("audition").textContent = "任务试演";
    watchTasks(scene);
    const firstSequence = hasSequence && !sequencePresent;
    sequencePresent = hasSequence;
    if (flags.sequence && !snow.static && (hasSequence || balls.size)) {
      for (const [id, row] of balls)
        if (!nodes.has(id)) {
          row.remove();
          balls.delete(id);
        } else if (geometry) positionBalls(id, row);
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
        period = episode ? 1.9 : Math.max(0.68, 1.42 - group.length * 0.13),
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
      const progress = episode ? clampUnit((part - 0.08) / 0.8) : smooth((part - 0.04) / 0.87);
      const travel = (portion) => episode ? smooth(portion) : portion;
      if (way) {
        const forward = way.from === first;
        const at = (amount) => sample(way, forward ? amount : 1 - amount);
        const edge = episode ? 0.32 : 0.23;
        if (progress < edge) between(pin(out), at(0), travel(progress / edge), 16);
        else if (progress > 1 - edge) between(at(1), pin(into), travel((progress - 1 + edge) / edge), 17);
        else {
          const point = at(travel((progress - edge) / (1 - 2 * edge)));
          left = point.left;
          top = point.top;
          flip = forward ? 1 : -1;
        }
      } else between(pin(out), pin(into), progress, 34);
      turn = progress * Math.PI * (episode ? 2 : 4) * (out.left < into.left ? 1 : -1);
      squash = 1 - (episode ? 0.14 : 0.32) * Math.sin(Math.PI * clampUnit((part - 0.85) / 0.15));
      if (!episode && part > 0.86 && step % 3 === 1) {
        symbol = "!";
        left += Math.sin((part - 0.86) * 24) * 9 * flip;
        turn -= 0.32 * flip;
      }
    } else if (mode === "solo") {
      const patience = episode ? 2.8 : 7,
        nap = episode ? 5 : 21;
      const swing = Math.min(box.width * 0.34, 98),
        span = episode ? smooth(age / patience) : Math.min(age, patience) / 1.55;
      left += Math.sin(span * Math.PI * (episode ? 2 : 1)) * swing;
      if (age < patience) {
        turn = episode ? Math.sin(span * Math.PI * 2) * 0.35 : span * 2 * Math.PI;
        top -= episode ? Math.sin(span * Math.PI * 3) ** 2 * 7 : Math.abs(Math.sin(age * 7)) * 10;
        pose = "roll";
      } else if (age < nap) {
        row = 1;
        turn = Math.sin(age * 2.7) * 0.13;
        pose = "wait";
        symbol = age % 3 < 1.5 ? "···" : "";
      } else {
        pose = "sleep";
        row = 0;
        const doze = episode ? smooth((age - nap) / 0.55) : 1;
        turn = -0.22 * doze;
        squash = 1 - doze * (0.39 - Math.sin(age * 2.1) * 0.055);
        symbol = "z Z";
        top += 2;
      }
    } else if (mode === "fail") {
      row = 1;
      symbol = age < 2.32 ? "?" : "";
      turn = age > 0.5 ? -0.13 : 0;
      hide = smooth((age - 2) / 0.94);
      top += hide * size * scale * 0.78;
    } else if (mode === "party" && episode) {
      const seat = pin(cards.get(actor.members[0]));
      left = actor.from?.left ?? seat.left;
      top = actor.from?.top ?? seat.top;
      row = 4;
      top -= Math.sin(Math.PI * clampUnit((age - 0.25) / 0.78)) * 17;
      symbol = age < 1.2 ? "✓" : "";
      fireworks(age, left);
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
      const progress = mode === "boost" ? 0.5 + 0.5 * smooth(age / (episode ? 1.04 : 0.72)) : 0.5;
      const spot = sample(route, progress);
      row = mode === "boost" ? 4 : 3;
      left = spot.left;
      top = spot.top + size * scale * 0.65;
      turn = mode === "shiver" ? Math.sin(age * (episode ? 14 : 46)) * 0.11 : Math.sin(age * (episode ? 2.5 : 4)) * 0.3;
      if (mode === "boost") {
        const vault = episode ? smooth((age - 0.84) / 0.68) : smooth((age - 0.48) / 0.4);
        between({ left, top }, pin(box), vault, 15);
        turn = episode ? -0.32 * (1 - vault) : age < 0.7 ? -0.36 : 0;
      }
      if (mode === "shiver") symbol = "❄";
    } else if (mode === "cheer") {
      row = 4;
      symbol = age < 0.35 ? "!" : "✦";
      const beat = episode ? age / 1.48 : age;
      squash = 1 - (episode ? 0.24 : 0.34) * Math.sin(clampUnit(beat / 0.18) * Math.PI);
      top -= Math.abs(Math.sin(Math.max(0, beat - 0.14) * 6.6)) * Math.max(0, 1 - beat / 1.48) * 34;
    }
    if (episode) {
      const from = actor.from;
      if (from && age < 0.66) {
        const blend = smooth(age / 0.66);
        left = from.left + (left - from.left) * blend;
        top = from.top + (top - from.top) * blend;
        if (mode === "boost" && Math.abs(left - from.left) > 1) top -= 10 * Math.sin(blend * Math.PI);
        turn = from.turn + Math.atan2(Math.sin(turn - from.turn), Math.cos(turn - from.turn)) * blend;
        squash = from.squash + (squash - from.squash) * blend;
      }
      actor.last = { left, top, turn, squash };
    }
    if (guest.dataset.duty !== pose) guest.dataset.duty = pose;
    guest.classList.add("away");
    guest.style.backgroundPosition =
      (-Math.floor(age * (pose === "sleep" ? 2 : episode ? 7 : 11)) % 8) * size + "px " + -row * size + "px";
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
    return true;
  }
  function fireworks(age, guestLeft) {
    if (age >= 3.87) {
      burst.hidden = true;
      return;
    }
    const detailLoss = snow.detailLoss;
    const width = episode ? state.width : Math.min(state.width, 294);
    if (burst.width !== width || burst.height !== 174) {
      burst.width = width;
      burst.height = 174;
    }
    burst.hidden = false;
    burst.style.left = (episode ? 0 : Math.max(0, guestLeft - width + 12)) + "px";
    burst.style.top = (episode ? 0 : state.height - 196) + "px";
    const ink = burst.getContext("2d");
    ink.clearRect(0, 0, width, burst.height);
    const day = stage.dataset.theme === "light";
    const reverse = episode && guestLeft < width / 2;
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
      const left = width * (reverse ? 1 - center : center);
      const launch = width * (reverse ? 1 - origin : origin);
      const floor = episode && !finale ? 121 : 152;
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
  function playSample() {
    const { name, caption, task, done } = preview;
    const width = board.clientWidth, height = board.clientHeight;
    const light = name === "rainbow" || (name !== "storm" && document.documentElement.dataset.theme === "light");
    stage.dataset.theme = light ? "light" : "dark";
    el("bar").style.display = "none";
    snow.theme(light);
    snow.resize(width, height);
    cleanup(() => {
      clearTimeout(expiry);
      clearTimeout(showTimer);
      cancelAnimationFrame(pendingFrame);
    });
    const heading = set.querySelector("small");
    heading.textContent = "❄\u3000" + caption + " · 试演";
    canvasId = readScene().doc.id;
    if (task) {
      performanceStart = timeNow();
      episode = { index: name === "solo" ? 1 : name === "fail" ? 2 : name };
      set.hidden = false;
      layout();
      return;
    }
    const after = (ms, action) => {
      const timer = setTimeout(action, ms);
      cleanup(() => clearTimeout(timer));
    };
    const duration = { smoke: 5100, sequence: 4800, storm: 5200, rainbow: 10300, ride: 8900, dig: 7000, build: 10900 };
    after(duration[name] || 3400, done);
    const scenery = document.createElement("div");
    scenery.id = "scenery";
    el("rainbow").after(scenery);
    stage.append(heading);
    const view = { x: 0, y: 0, k: 1, width, height };
    function card(id, x, y, w, text) {
      const item = document.createElement("div");
      item.textContent = text;
      item.style.cssText = "left:" + x + "px;top:" + y + "px;width:" + w + "px";
      scenery.append(item);
      nodes.set(id, { id, x, y, w, h: 54 });
      return item;
    }
    const weather = name === "storm" || name === "rainbow";
    const split = name === "ride" || name === "freeze";
    const span = Math.round(Math.min(114, width * 0.24));
    const ground = snow.stats().village.home;
    if (split) {
      card("left", 38, 84, span, "01");
      card("right", width - span - 26, 158, span, "02");
    } else if (weather || ["arrival", "sequence", "throw"].includes(name)) {
      const item = card("sample", Math.round(width / 2 - 74), weather ? height - 144 : 114, 148,
        { arrival: "新卡片", sequence: "序列帧 · 0 / 12", throw: "抖落积雪" }[name] || "雷雨过后");
      if (name === "arrival") item.animate([{ opacity: 0, translate: "0 14px" }, { opacity: 1, translate: "0 0" }], {duration: 620});
    }
    snow.layout([...nodes.values()], view, false);
    if (name === "ride") {
      const start = { x: span + 38, y: 111 }, end = { x: width - span - 26, y: 185 };
      snow.tracks([{source: "left", target: "right", left: 38, top: 84, start, end, bend: 40}]);
      const wire = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      const path = document.createElementNS(wire.namespaceURI, "path");
      path.setAttribute("d", "M" + start.x + " 111 C" + (start.x + 40) + " 111 " + (end.x - 40) + " 185 " + end.x + " 185");
      wire.append(path);
      scenery.append(wire);
      after(520, () => snow.ride("left"));
    } else if (weather) {
      for (let legs = 2; legs <= 6; legs++) after(legs * 200, () => snow.charge("sample", legs));
      after(1530, () => snow.releaseStorm("sample"));
    } else if (name === "sequence") {
      const item = scenery.firstChild;
      item.dataset.id = "sample";
      const progress = document.createElement("progress");
      progress.max = 12;
      const wrapper = document.createElement("div");
      wrapper.className = "sequence-progress";
      wrapper.hidden = true;
      wrapper.append(progress);
      item.append(wrapper);
      for (let index = 1; index <= 12; index++) after(250 * index, () => {
        progress.value = index;
        item.firstChild.nodeValue = "序列帧 · " + index + " / 12";
        frameProgress(item);
      });
      after(3520, () => { wrapper.remove(); frameProgress(item); });
    } else if (name === "freeze") {
      const box = document.createElement("div");
      box.id = "sample-box";
      box.style.cssText = "left:16px;top:62px;width:" + (width - 32) + "px;height:" + (height - 70) + "px";
      after(350, () => {
        stage.append(box);
        box.animate([{scale: "0.1"}, {scale: "1"}], {duration: 420});
      });
      after(760, () => snow.selectBox(box));
      after(2000, () => { box.hidden = true; snow.selectBox(box); });
    } else if (name === "smoke") working = true;
    else if (name === "parcel") {
      after(480, () => snow.delivery("carry"));
      after(1820, () => snow.delivery("saved"));
    } else if (name === "arrival") after(470, () => snow.arrive(nodes.get("sample")));
    else if (name === "throw") {
      after(760, () => {
        scenery.firstChild.animate([{ translate: "0" }, { translate: "-18px" }, { translate: "0" }], { duration: 360 });
        snow.shed("sample", 640, -30);
      });
    } else if (name === "dig") after(550, () => snow.tap("snow", Math.min(width - 38, ground + 100)));
    else if (name === "returning") {
      snow.demonstrate(name);
      after(1040, () => snow.returnToWork());
    } else after(540, () => snow.demonstrate(name));
  }
  if (preview) return playSample();
  cleanup(closeShow);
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
        event.composedPath().includes(host)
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
    if (flags.storm) measureSwing(drag, pos, event.timeStamp);
    if (flags.throw) measureThrow(drag, pos, event.timeStamp);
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
      flags.throw &&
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
    clearTimeout(showTimer);
  });
  const boardObserver = new MutationObserver((entries) => {
      if (sequencePresent && flags.sequence && snow.enabled && !snow.static) {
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
            record.target.closest?.(".group-queue,.card-state-overlay,.generation-status") ||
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
        if (snow.enabled && flags.freeze) snow.selectBox(marquee);
      }),
      marquee,
      { attributes: true, attributeFilter: ["style", "hidden"] },
    );
  listen(document, "visibilitychange", () => {
    if (document.hidden) {
      closeShow();
      exporting = false;
      sequencePresent = false;
      clearBalls();
    } else refresh();
  });
  night();
  syncButtons();
  snow.resize(board.clientWidth, board.clientHeight);
  layout();
  return {
    refresh,
    get enabled() {
      return snow.enabled;
    },
  };
  ${gestureSource}
}`;
