#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");
const { checkDocument } = require("./ui-json-check.cjs");

function inside(root, file) {
  const rel = path.relative(root, file);
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}
function readProjectConfig(root) {
  const source = ".project/project.json";
  const file = path.join(root, source);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    const publish = raw && typeof raw.taptap_publish === "object" ? raw.taptap_publish : raw;
    const orientation = publish && (publish.screen_orientation || publish.orientation);
    return { orientation: orientation === "landscape" || orientation === "portrait" ? orientation : null, source };
  } catch (error) {
    if (error.code === "ENOENT") return { orientation: null, source, missing: true };
    return { orientation: null, source, error: error.message };
  }
}
function checkExportManifest(root, assets, files, diagnostics) {
  const relative = "assets/ui/ui-export-manifest.ui.json";
  const file = path.join(assets, "ui", "ui-export-manifest.ui.json");
  if (!fs.existsSync(file)) return;
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    diagnostics.push({ code: "UI_MANIFEST_PARSE", severity: "error", file: relative, pointer: "",
      message: error.message });
    return;
  }
  const categories = ["pages", "components", "templates"];
  const actual = new Set(files.map(item => path.relative(assets, item).split(path.sep).join("/")));
  categories.forEach(kind => {
    const listed = Array.isArray(manifest[kind]) ? manifest[kind].filter(item => typeof item === "string") : [];
    const listedSet = new Set(listed);
    const actualFiles = [...actual].filter(item => item.startsWith("ui/" + kind + "/"));
    const missing = listed.filter(item => !actual.has(item));
    const unlisted = actualFiles.filter(item => !listedSet.has(item));
    if (missing.length) diagnostics.push({ code: "UI_MANIFEST_MISSING_FILE", severity: "error",
      file: relative, pointer: "/" + kind, message: "导出清单登记了不存在的文件：" + missing.join(", ") });
    if (unlisted.length) diagnostics.push({ code: "UI_MANIFEST_STALE", severity: "warning",
      file: relative, pointer: "/" + kind, message: "目录中有 " + unlisted.length +
        " 个 " + kind + " 文件未登记，清单可能来自旧导出：" + unlisted.slice(0, 5).join(", ") +
        (unlisted.length > 5 ? " …" : "") });
  });
}
function isProjectRelativePath(value, suffix) {
  return typeof value === "string" && value.toLowerCase().endsWith(suffix) &&
    !/[:\\\0]/.test(value) &&
    value.split("/").every(part => part !== "" && part !== "." && part !== "..");
}

function checkExtractionManifest(root, assets, files, diagnostics) {
  const relative = "docs/.ui-extraction/manifest.json";
  const report = (code, pointer, message) => {
    diagnostics.push({ code, severity: "error", file: relative, pointer, message });
  };

  let manifest;
  try {
    const file = fs.realpathSync(path.join(root, relative));
    if (!inside(root, file)) throw new Error("清单路径越出项目根目录。");
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) {
      throw new Error("清单须为不超过 4 MiB 的普通文件。");
    }
    manifest = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    if (error.code === "ENOENT") {
      report("UI_EXTRACTION_MANIFEST_MISSING", "", "未找到 UI 提取清单。");
    } else {
      report("UI_EXTRACTION_MANIFEST_READ", "", error.message);
    }
    return;
  }

  if (manifest?.version !== 1 || !Array.isArray(manifest.entries)) {
    report("UI_EXTRACTION_MANIFEST_SCHEMA", "", "清单须包含 version: 1 和 entries 数组。");
    return;
  }

  const ids = new Set();
  const owners = new Map();
  const actual = new Set(files.map(file => "assets/" + path.relative(assets, file).split(path.sep).join("/")));
  const statuses = ["pending", "exported", "reused", "skipped"];

  for (const [index, entry] of manifest.entries.entries()) {
    const pointer = "/entries/" + index;
    const schema = (key, message) => report("UI_EXTRACTION_MANIFEST_SCHEMA", pointer + key, message);
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      schema("", "清单条目须为对象。");
      continue;
    }

    const { id, sources, status, outputs, reason } = entry;
    if (typeof id !== "string" || !id.trim() || id !== id.trim()) {
      schema("/id", "id 须为非空且无首尾空白的字符串。");
    } else if (ids.has(id)) {
      report("UI_EXTRACTION_MANIFEST_DUPLICATE", pointer + "/id", "重复的 id：" + id);
    } else {
      ids.add(id);
    }

    if (!Array.isArray(sources) || !sources.length) {
      schema("/sources", "sources 须为非空数组。");
    } else {
      for (const [sourceIndex, source] of sources.entries()) {
        if (!isProjectRelativePath(source, ".lua")) {
          schema("/sources/" + sourceIndex, "源码须为项目相对 Lua 路径。");
        }
      }
    }

    if (!statuses.includes(status)) schema("/status", "条目状态无效。");
    if (status === "pending") {
      report("UI_EXTRACTION_MANIFEST_PENDING", pointer + "/status", "条目尚未完成提取。");
    }
    if (status === "skipped" && (typeof reason !== "string" || !reason.trim())) {
      schema("/reason", "跳过条目须填写理由。");
    }

    if (!Array.isArray(outputs)) {
      schema("/outputs", "outputs 须为数组。");
      continue;
    }
    if ((status === "exported" || status === "reused") && !outputs.length) {
      schema("/outputs", "已导出或复用的条目须登记至少一个产物。");
    }
    if (status === "skipped" && outputs.length) {
      schema("/outputs", "跳过条目的 outputs 须为空数组。");
    }
    for (const [outputIndex, output] of outputs.entries()) {
      const key = "/outputs/" + outputIndex;
      if (!isProjectRelativePath(output, ".ui.json") || !output.startsWith("assets/ui/")) {
        schema(key, "产物须为 assets/ui/ 下的项目相对 .ui.json 路径。");
        continue;
      }
      const previous = owners.get(output);
      if (previous) {
        report("UI_EXTRACTION_MANIFEST_DUPLICATE", pointer + key, "产物已登记于 " + previous + "：" + output);
      } else {
        owners.set(output, pointer + key);
      }
      if ((status === "exported" || status === "reused") && !actual.has(output)) {
        report("UI_EXTRACTION_MANIFEST_OUTPUT_MISSING", pointer + key, "未扫描到登记的产物：" + output);
      }
    }
  }
}

function main(argv) {
  if (argv.includes("--help")) {
    console.log("node check-ui.cjs --project <game-root> [--check-manifest | --file assets/ui/page.ui.json] [--format json|text]");
    return 0;
  }
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--check-manifest") {
      args[argv[i]] = true;
      continue;
    }
    if (!["--project", "--file", "--format"].includes(argv[i]) || !argv[i + 1] || argv[i + 1].startsWith("--")) {
      throw new Error("Unknown or incomplete argument: " + argv[i]);
    }
    args[argv[i]] = argv[i + 1];
    i++;
  }
  if (!args["--project"]) throw new Error("--project is required");
  if (args["--check-manifest"] && args["--file"]) {
    throw new Error("--check-manifest requires a whole-project check without --file");
  }
  const format = args["--format"] || "text";
  if (!["json", "text"].includes(format)) throw new Error("--format must be json or text");
  const root = fs.realpathSync(args["--project"]);
  const assets = fs.realpathSync(path.join(root, "assets"));
  if (!inside(root, assets)) throw new Error("assets must be inside the project");
  const files = [], scanDiagnostics = [];
  function scan(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if ([".git", "node_modules"].includes(entry.name)) continue;
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        scanDiagnostics.push({ code: "UI_SCAN_SYMLINK", severity: "warning",
          file: path.relative(root, file), pointer: "", message: "未递归扫描符号链接，请检查其目标。" });
      } else if (entry.isDirectory()) scan(file);
      else if (/\.ui\.json$/i.test(entry.name)) files.push(file);
    }
  }
  if (args["--file"]) {
    const target = path.resolve(root, args["--file"]);
    if (!inside(assets, target) || !/\.ui\.json$/i.test(target)) throw new Error("--file must be a .ui.json inside assets");
    const real = fs.realpathSync(target);
    if (!inside(assets, real)) throw new Error("--file symlink escapes assets");
    files.push(real);
  } else scan(assets);
  const projectConfig = readProjectConfig(root);
  const report = { version: 1, files: files.length, errors: 0, warnings: 0,
    projectConfig,
    diagnostics: scanDiagnostics, skipped: [] };
  if (!args["--file"]) checkExportManifest(root, assets, files, report.diagnostics);
  if (args["--check-manifest"]) checkExtractionManifest(root, assets, files, report.diagnostics);
  if (projectConfig.error) report.diagnostics.push({ code: "UI_PROJECT_CONFIG_PARSE", severity: "error",
    file: projectConfig.source, pointer: "", message: projectConfig.error });
  else if (projectConfig.missing) report.diagnostics.push({ code: "UI_PROJECT_CONFIG_MISSING", severity: "warning",
    file: projectConfig.source, pointer: "", message: "未找到项目屏幕方向配置；页面预览可能使用错误的横竖屏设备。" });
  const skipped = new Set();
  function resourceExists(ref) {
    const file = path.resolve(assets, ref);
    if (!inside(assets, file)) return false;
    try {
      const real = fs.realpathSync(file);
      if (!inside(assets, real)) return false;
      fs.accessSync(real, fs.constants.R_OK);
      return fs.statSync(real).isFile();
    } catch (_) { return false; }
  }
  for (const file of files) {
    const relative = path.relative(root, file).split(path.sep).join("/");
    let tree;
    try {
      if (fs.statSync(file).size > 4 * 1024 * 1024) throw new Error("File exceeds 4 MiB");
      tree = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    } catch (error) {
      report.diagnostics.push({ code: "UI_JSON_PARSE", severity: "error",
        file: relative, pointer: "", message: error.message });
      continue;
    }
    const result = checkDocument({ file: relative, tree, resourceExists });
    report.diagnostics.push(...result.diagnostics);
    if (projectConfig.orientation && /assets\/ui\/pages\//i.test(relative) &&
        typeof tree.width === "number" && typeof tree.height === "number") {
      const landscape = tree.width >= tree.height;
      if ((projectConfig.orientation === "landscape") !== landscape) {
        report.diagnostics.push({ code: "UI_DESIGN_ORIENTATION", severity: "error", file: relative,
          pointer: "/width", message: "页面根尺寸 " + tree.width + "×" + tree.height +
            " 与项目配置的 " + projectConfig.orientation + " 方向不一致。" });
      }
    }
    result.skipped.forEach(item => skipped.add(item));
  }
  if (!files.length) report.diagnostics.push({ code: "UI_NO_FILES", severity: "error",
    file: "assets", pointer: "", message: "未找到 .ui.json；先确认项目根目录，或使用 lua-ui-to-json 提取。" });
  report.errors = report.diagnostics.filter(d => d.severity === "error").length;
  report.warnings = report.diagnostics.filter(d => d.severity === "warning").length;
  if (args["--check-manifest"]) skipped.add("Lua route coverage");
  report.skipped = [...skipped];
  if (format === "json") console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`${report.files} files, ${report.errors} errors, ${report.warnings} warnings`);
    for (const d of report.diagnostics) console.log(`[${d.severity}] ${d.code} ${d.file}${d.pointer}: ${d.message}`);
    console.log("Not verified: " + (report.skipped.join(", ") || "No documents checked"));
    console.log("Static checks do not prove runtime or visual equivalence.");
  }
  return report.errors ? 1 : 0;
}
try { process.exitCode = main(process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 2; }
