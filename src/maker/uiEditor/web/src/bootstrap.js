try {
  const cacheVersion = "20261105-ui-fonts";
  const rendering = new URLSearchParams(location.search).has("render");
  window.UrhoxYogaEngine = (await import("../vendor/yoga-layout/dist/src/index.js")).default;
  await import("../skills/lua-ui-to-json/scripts/ui-json-check.js?" + cacheVersion);
  for (const name of [
    "config", "project-config", "yoga-lite", "geom", "history", "doc", "assets", "ui-tools", "tree",
    "inspector", "nanovg", "canvas", "commands", "layout", "transform", "input", "preview", "save",
    "comparison", "workbench", "context-menu", "hotkeys", "guidance", "adapt", "adapt-ui", "editor", "chrome",
  ]) {
    if (rendering && ["editor", "chrome", "save", "comparison", "workbench", "context-menu", "hotkeys", "guidance", "adapt", "adapt-ui", "layout"].includes(name)) continue;
    await import("./" + name + ".js?" + cacheVersion);
  }
  await import("./automation.js?" + cacheVersion);
} catch (error) {
  console.error(error);
  document.getElementById("sessionStatus").textContent = "编辑器加载失败，请刷新重试；仍失败请检查站点文件是否发布完整。";
  ["canvasRefreshBtn", "treeRefreshBtn", "saveBtn", "checkUiBtn"].forEach(function (id) {
    var button = document.getElementById(id);
    if (button) button.disabled = true;
  });
}
