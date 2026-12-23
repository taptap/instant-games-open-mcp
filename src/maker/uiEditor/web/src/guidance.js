(function () {
  "use strict";
  function el(id) { return document.getElementById(id); }
  var prompt = "请处理制造工作台当前项目的 UI。已有 Lua 代码写死的 UI，使用内置 lua-ui-to-json Skill 提取并检查 .ui.json；设计稿或切图使用 maker-ui-workflow Skill。" +
    "先检查已有 Lua UI、设计稿、素材和 .ui.json，按我的要求从相应阶段继续。" +
    "提取 Lua UI 时保留布局约束和资源引用，行为逻辑留在 Lua，并运行 Skill 自带的静态检查脚本。" +
    "先按布局归并，选一个界面试提取；不要按运行状态批量导出。只变数量、文案、选中或显隐的状态共用布局，动态列表只提取单项模板。" +
    "遇到 NanoVG 自绘，按该 Skill 的 NanoVG 指引提取命名图层，保留曲线和渐变，说明未支持的调用及运行时接入状态。" +
    "设计稿拆分时记录元素 ID、位置和层级，切图与布局明确绑定，再按布局组装。" +
    "新增文件显式生成 meta，在制造工作台 UI 编辑器中对照原 UI 或设计稿检查。" +
    "不要覆盖我手工修改过的 UI，不修改游戏加载入口或玩法。";
  var guidance = (window.UrhoxConfig && window.UrhoxConfig.GUIDANCE) || {};
  if (typeof guidance.prompt === "string" && guidance.prompt) prompt = guidance.prompt;
  if (Array.isArray(guidance.steps) && guidance.steps.length) {
    var list = document.querySelector("#missingUiDialog .guide-list");
    if (list) {
      list.textContent = "";
      guidance.steps.forEach(function (step) {
        var item = document.createElement("li");
        item.textContent = String(step);
        list.appendChild(item);
      });
    }
  }
  el("skillPrompt").value = prompt;
  // Success shows on the button itself; only the manual-copy fallback needs the status line.
  async function copy(textarea, status, button) {
    status.textContent = "";
    try {
      await navigator.clipboard.writeText(textarea.value);
      if (!button.dataset.label) button.dataset.label = button.textContent;
      button.textContent = "已复制";
      clearTimeout(button.copyTimer);
      button.copyTimer = setTimeout(function () { button.textContent = button.dataset.label; }, 1500);
    } catch (_) {
      var details = textarea.closest("details");
      if (details) details.open = true;
      textarea.focus();
      textarea.select();
      status.textContent = "浏览器未允许自动复制，文本已选中，请按 Ctrl/Cmd+C。";
    }
  }
  function openGuide(projectName) {
    el("missingUiTitle").textContent = projectName ? "这个项目没有 .ui.json" : "UI 提取与设计稿还原";
    el("missingUiDescription").textContent = projectName
      ? "在「" + projectName + "」中未找到 .ui.json。可让 AI 提取已有 Lua UI，或从设计稿、素材组装，完成后点击「刷新」。顶部问号可查看在线示例。"
      : guidance.description || "把下面的指令交给 AI，使用 Maker 内置工作流。已有 UI 可以直接对照编辑。";
    el("skillCopyStatus").textContent = "";
    if (!el("missingUiDialog").open) el("missingUiDialog").showModal();
  }
  el("skillHelpBtn").addEventListener("click", function () { openGuide(); });
  el("copySkillPrompt").addEventListener("click", function () {
    return copy(el("skillPrompt"), el("skillCopyStatus"), el("copySkillPrompt"));
  });
  function checkDocument() {
    var api = window.UrhoxPreview;
    if (!api || !api.tree || (window.UrhoxProject && window.UrhoxProject.isOpening && window.UrhoxProject.isOpening())) return;
    var project = window.UrhoxProject;
    var resourcesReady = project && (!project.isResourceIndexReady || project.isResourceIndexReady());
    var report = window.UrhoxUICheck.checkDocument({
      file: api.currentPath, tree: api.getJSON(),
      resourceExists: resourcesReady ? project.resourceExists : null,
    });
    if (!resourcesReady) {
      report.warnings += 1;
      report.diagnostics.push({ code: "UI_RESOURCE_INDEX_PENDING", severity: "warning",
        file: api.currentPath, pointer: "", message: "资源索引尚未就绪，本次未检查资源是否存在。请等待项目加载完成后重试；加载失败时先处理顶栏错误。" });
    }
    return report;
  }
  function updateCheckStatus(report) {
    var button = el("checkUiBtn");
    var errors = report ? report.errors : 0;
    var warnings = report ? report.warnings : 0;
    button.classList.toggle("has-ui-errors", errors > 0);
    button.setAttribute("aria-label", errors ? "检查 UI，" + errors + " 个错误" : "检查 UI");
    button.title = errors ? errors + " 个 UI 错误，点击查看详情" : "检查当前 UI 文档";
    button.textContent = errors ? "检查 UI (" + errors + " 错误)" : "检查 UI";
    var badge = el("moreToolsBadge");
    if (badge) {
      badge.classList.toggle("hidden", !errors && !warnings);
      badge.classList.toggle("error", errors > 0);
    }
  }
  var checkTimer = 0;
  function scheduleCheck() {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(function () { updateCheckStatus(checkDocument()); }, 250);
  }
  window.addEventListener("urhox:documentchange", scheduleCheck);
  window.addEventListener("urhox:documentschange", scheduleCheck);
  scheduleCheck();
  el("checkUiBtn").addEventListener("click", function () {
    var report = checkDocument();
    updateCheckStatus(report);
    if (!report) return;
    var api = window.UrhoxPreview;
    var tree = api.tree;
    el("uiCheckSummary").textContent = report.errors + " 个错误，" + report.warnings + " 个提示 · 当前文档";
    el("uiCheckOutput").value = JSON.stringify(report, null, 2);
    el("checkCopyStatus").textContent = "";
    var list = el("uiCheckList");
    list.replaceChildren();
    report.diagnostics.forEach(function (d) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "diagnostic-item " + d.severity;
      button.textContent = (d.severity === "error" ? "错误" : "提示") + " · " + d.code +
        "\n" + (d.pointer || "/") + "\n" + d.message;
      button.title = "定位源节点";
      button.addEventListener("click", function () {
        el("uiCheckDialog").close();
        if (api.tree === tree) api.selectDiagnosticNode(d.pointer);
      });
      list.appendChild(button);
    });
    if (!report.diagnostics.length) {
      var empty = document.createElement("p");
      empty.textContent = "当前静态检查未发现问题。";
      list.appendChild(empty);
    }
    el("uiCheckDialog").showModal();
  });
  el("copyCheckReport").addEventListener("click", function () {
    return copy(el("uiCheckOutput"), el("checkCopyStatus"), el("copyCheckReport"));
  });
  el("closeCheckReport").addEventListener("click", function () { el("uiCheckDialog").close(); });
  window.UrhoxGuidance = { open: openGuide };
})();
