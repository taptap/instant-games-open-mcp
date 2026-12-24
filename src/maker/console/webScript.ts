import { consoleDialogScript } from './dialogUi.js';
import { gitBranchesScript } from './gitBranchesUi.js';
import { consoleIcons } from './webIcons.js';
import { markdownReaderScript } from '../markdownReader.js';
import { consoleThemeScript } from '../webTheme.js';
import { modelSettingsScript } from './modelSettingsUi.js';
import { contextCheckScript } from './contextCheckUi.js';
import { architecturePreviewScript } from './architecturePreview.js';
import { assetCheckScript } from './assetCheckUi.js';
import { assetLibraryScript } from './assetLibraryUi.js';
import { particleScript } from './particleUi.js';
import { projectAssetsScript } from './projectAssetsUi.js';

export const consoleScript = String.raw`
${consoleThemeScript}
(function(){
'use strict';
const iconNodes = ${JSON.stringify(consoleIcons)};
const initialQuery = new URLSearchParams(location.search);
let projectid = initialQuery.get('projectid') || '';
let selected = initialQuery.get('project') || '';
const hasExplicitProject = initialQuery.has('projectid') || initialQuery.has('project');
let pendingCanvasTemplateHint =
  initialQuery.get('category') || initialQuery.get('template_q')
    ? {
        category: initialQuery.get('category') || '',
        q: initialQuery.get('template_q') || '',
      }
    : null;
let pendingUiFile = initialQuery.get('ui') || '';
let uiOpenRequestSeq = 0;
const workbenchTabId =
  'tab-' +
  (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + '-' + Date.now().toString(36));
let page = selected ? 'overview' : 'projects';
let otherTab = 'motion';
let motionFrame;
let stackFrame;
const otherTitle = () => document.querySelector('[data-other-tab="' + otherTab + '"]')?.textContent || '其他';
let selectionEpoch = 0;
let viewEpoch = 0;
let projectNotice = '';
let state = {projects: [], tasks: []};
let loaded = false;
let fortuneTimer;
let fortuneReady = false;
function fortuneMode() {
  return window.MakerConsole.getTheme();
}
function fortuneUrl() {
  return 'https://liangdong-ttm.github.io/gdev-fortune/?embed=1&theme=dungeon&mode=' + fortuneMode();
}
function fortuneIsOpen() {
  return $('fortune-toggle')?.getAttribute('aria-expanded') === 'true';
}
function positionFortune() {
  const toggle = $('fortune-toggle');
  const panel = $('fortune-panel');
  if (!toggle || !panel || !fortuneIsOpen()) return;
  const anchor = toggle.getBoundingClientRect();
  const width = 320;
  const height = 820;
  const scale = Math.max(0.1, Math.min(0.78, (window.innerWidth - 24) / width, (anchor.top - 12) / height, 1));
  panel.style.width = width + 'px';
  panel.style.height = height + 'px';
  panel.style.transform = 'scale(' + scale + ')';
  panel.style.transformOrigin = 'left bottom';
  const visualWidth = width * scale;
  panel.style.left = Math.max(12, Math.min(anchor.left, window.innerWidth - visualWidth - 12)) + 'px';
  panel.style.bottom = Math.max(8, window.innerHeight - anchor.top - 4) + 'px';
}
function closeFortune() {
  clearTimeout(fortuneTimer);
  const panel = $('fortune-panel');
  if (panel) {
    panel.hidden = true;
  }
  $('fortune-toggle')?.setAttribute('aria-expanded','false');
}
function scheduleCloseFortune() {
  clearTimeout(fortuneTimer);
  fortuneTimer = setTimeout(closeFortune, 400);
}
function loadFortuneFrame(reload) {
  const frame = $('fortune-frame');
  const panel = $('fortune-panel');
  if (!frame || !panel) return;
  if (!reload && frame.dataset.mode === fortuneMode() && frame.getAttribute('src')) return;
  if (panel.parentElement !== document.body) document.body.append(panel);
  frame.dataset.mode = fortuneMode();
  frame.src = fortuneUrl();
}
function revealFortune() {
  fortuneReady = true;
  $('fortune-panel').hidden = true;
  $('fortune-panel').classList.remove('fortune-preload');
  $('fortune-corner').hidden = false;
}
function beginFortuneLoad(reload) {
  fortuneReady = false;
  $('fortune-corner').hidden = true;
  $('fortune-panel').hidden = true;
  $('fortune-panel').classList.add('fortune-preload');
  loadFortuneFrame(reload);
}
function openFortune() {
  clearTimeout(fortuneTimer);
  if (!fortuneReady) return;
  const panel = $('fortune-panel');
  if (!panel) return;
  if (panel.parentElement !== document.body) document.body.append(panel);
  panel.hidden = false;
  loadFortuneFrame();
  $('fortune-toggle').setAttribute('aria-expanded','true');
  positionFortune();
}
function bindFortuneHover(element) {
  element.addEventListener('mouseenter',() => { clearTimeout(fortuneTimer); openFortune(); });
  element.addEventListener('mouseleave',scheduleCloseFortune);
}
let documentTab = 'docs', documentSearch = '', documentItems = [], documentSelected = '';
let requestedSkill = initialQuery.get('skill') || '';
if (requestedSkill) documentTab = 'skills';
let documentRequest = 0, documentDirectoryRequest = 0;
${markdownReaderScript}
function openRelativeDocument(href) {
  const current = documentItems.find(item => item.id === documentSelected);
  if (!current) return;
  let relative;
  try { relative = decodeURIComponent(new URL(href,'https://local.invalid/' + current.relativePath).pathname.slice(1)); }
  catch (_) { return; }
  const next = documentItems.find(item => item.source === current.source && item.relativePath === relative);
  if (next) { documentTab = next.kind; documentSearch = ''; renderDocumentDirectory(); void openDocument(next); }
  else announce('该链接不在当前文档目录中');
}
function documentApi(id) {
  const query = new URLSearchParams();
  if (currentProject()?.valid) query.set('project',selected);
  if (id) query.set('id',id);
  return '/api/documents?' + query;
}
async function openDocument(item) {
  const request = ++documentRequest, epoch = viewEpoch;
  documentSelected = item.id; renderDocumentDirectory();
  const reader = $('document-reader');
  if (!reader) return;
  replace(reader,[node('p','正在读取文档…','muted')]);
  try {
    const result = await api(documentApi(item.id));
    if (request !== documentRequest || epoch !== viewEpoch || page !== 'documents') return;
    const header = node('div',undefined,'document-reader-header');
    header.append(node('h2',item.title),button('复制文档链接',async () => {
      try {
        await navigator.clipboard.writeText(result.link);
        announce('文档链接已复制');
      } catch (_) {
        const fallback = node('input'); fallback.readOnly = true; fallback.value = result.link;
        fallback.setAttribute('aria-label','文档链接');
        header.append(fallback); fallback.focus(); fallback.select();
        notify('无法访问剪贴板，请复制已选中的文档链接');
      }
    },{icon:'link'}));
    replace(reader,[header,node('p',item.source + ' · ' + item.relativePath,'muted')]);
    if (item.purpose) {
      const intro = node('section',undefined,'document-intro');
      intro.append(node('p',item.purpose),node('p','适用范围：' + item.scope,'muted'));
      const related = documentItems.filter(entry => item.related?.includes(entry.id));
      if (related.length) {
        const links = node('div',undefined,'actions');
        links.append(node('span','相关资料','muted'));
        related.forEach(entry => links.append(button(entry.title,() => {
          documentTab = entry.kind; documentSearch = '';
          const search = $('document-search'); if (search) search.value = '';
          renderDocumentDirectory(); void openDocument(entry);
        },{className:'link'})));
        intro.append(links);
      }
      reader.append(intro);
    }
    const tokens = result.tokens || [];
    const content = node('div',undefined,'markdown-content');
    content.append(markdownNodes(tokens[0]?.type === 'heading' && tokens[0]?.depth === 1 ? tokens.slice(1) : tokens, openRelativeDocument)); reader.append(content);
    reader.scrollTop = 0;
  } catch (error) {
    if (request === documentRequest && epoch === viewEpoch) replace(reader,[node('p',error.message,'bad')]);
  }
}
function renderDocumentDirectory() {
  const target = $('document-directory');
  if (!target) return;
  const items = documentItems.filter(item => item.kind === documentTab &&
    (item.title + ' ' + item.relativePath + ' ' + item.category + ' ' + (item.purpose || '')).toLowerCase().includes(documentSearch.toLowerCase()));
  replace(target,[]);
  const groups = [...new Set(items.map(item => item.category))];
  for (const category of groups) {
    target.append(node('h3',category));
    for (const item of items.filter(item => item.category === category)) {
      const entry = button(item.title,() => void openDocument(item),{className:'link document-entry' + (item.featured ? ' document-featured' : '')});
      if (item.id === documentSelected) entry.setAttribute('aria-current','true');
      entry.title = item.source + ' · ' + item.relativePath; target.append(entry);
    }
  }
  if (!items.length) target.append(node('p',documentSearch ? '没有匹配的内容' : '暂无此类资料','muted'));
  document.querySelectorAll('[data-document-kind]').forEach(tab => {
    tab.setAttribute('aria-selected',String(tab.dataset.documentKind === documentTab));
  });
}
async function renderDocuments() {
  const epoch = viewEpoch;
  const request = ++documentDirectoryRequest;
  const toolbar = node('div',undefined,'document-toolbar');
  const tabs = node('div',undefined,'actions document-tabs'); tabs.setAttribute('role','tablist');
  [['docs','开发文档'],['project','项目文档'],['skills','Skill']].forEach(([kind,label]) => {
    const tab = button(label,() => {
      documentTab = kind; renderDocumentDirectory();
      const first = documentItems.find(item => item.kind === kind);
      if (first) void openDocument(first);
      else { documentRequest++; documentSelected = ''; replace($('document-reader'),[node('p','暂无此类资料','muted')]); }
    });
    tab.dataset.documentKind = kind; tab.setAttribute('role','tab'); tabs.append(tab);
  });
  const search = node('input'); search.id = 'document-search'; search.type = 'search'; search.placeholder = '搜索标题、用途或目录';
  search.setAttribute('aria-label','搜索文档与 Skill'); search.value = documentSearch;
  search.addEventListener('input',() => { documentSearch = search.value; renderDocumentDirectory(); });
  toolbar.append(tabs,search,button('刷新目录',() => void renderDocuments(),{icon:'refresh',iconOnly:true,className:'icon-button'}));
  const layout = node('div',undefined,'document-layout');
  const directory = node('aside'); directory.id = 'document-directory'; directory.setAttribute('aria-label','文档目录');
  const reader = node('article'); reader.id = 'document-reader';
  layout.append(directory,reader);
  replace($('view'),[toolbar,layout]);
  directory.append(node('p','正在读取目录…','muted'));
  documentItems = []; documentRequest++;
  try {
    const items = await api(documentApi());
    if (epoch !== viewEpoch || page !== 'documents' || request !== documentDirectoryRequest) return;
    documentItems = items; renderDocumentDirectory();
    let linkedSkill;
    if (requestedSkill) {
      const matches = items.filter(item => item.kind === 'skills' && item.relativePath.endsWith('/' + requestedSkill + '/SKILL.md'));
      linkedSkill = matches.find(item => item.source === 'Maker 内置') || matches[0];
      if (!linkedSkill) {
        replace(reader,[node('p','未找到关联 Skill：' + requestedSkill + '。请检查 Maker 版本或当前项目的 Skill 文件。','bad')]);
        return;
      }
      requestedSkill = '';
    }
    const first = linkedSkill || items.find(item => item.id === documentSelected && item.kind === documentTab) || items.find(item => item.kind === documentTab);
    if (first) void openDocument(first);
    else reader.append(node('p','暂无此类资料','muted'));
  } catch (error) {
    if (epoch === viewEpoch && page === 'documents' && request === documentDirectoryRequest) replace(directory,[node('p',error.message,'bad')]);
  }
}
let versionCatalog = null;
let versionQuery = false;
let versionError = false;
let updateSubmitting = false;
let updateNotice = '';
function renderVersionPicker() {
  const picker = $('maker-version-picker');
  if (!picker || !state.version) return;
  const current = state.version;
  const managed = state.distribution && state.distribution !== 'standalone';
  const updating = updateSubmitting || state.update?.status === 'running';
  const newer = versionCatalog?.updateAvailable === true;
  const label = updating ? '更新中…' : versionQuery ? '检查版本中…' :
    current + (managed ? '（插件管理）' : newer ? '（有新版本）' : '');
  replace(picker,[]);
  const active = node('option',label); active.value = ''; picker.append(active);
  if (!managed) {
    (versionCatalog?.versions || []).filter(v => v !== current).forEach(v => {
      const option = node('option',v + (v.includes('-') ? ' · Beta' : ' · 正式版'));
      option.value = v; picker.append(option);
    });
    const retry = node('option',versionError ? '获取版本失败，重试' : '检查更新');
    retry.value = 'check'; picker.append(retry);
  }
  picker.disabled = offline || updating || versionQuery || Boolean(managed);
  picker.className = newer ? 'pending' : 'muted';
  picker.title = managed ? '请通过对应客户端插件市场更新' : '选择 Maker MCP 版本';
  const job = state.update;
  const notice = job && job.status + ':' + job.version;
  if (job?.message && notice !== updateNotice) {
    updateNotice = notice;
    notify(job.message,job.status === 'succeeded' ? 'success' : 'error');
  }
}
async function loadVersions() {
  versionQuery = true; renderVersionPicker();
  try { versionCatalog = await api('/api/versions'); versionError = false; }
  catch (_) { versionError = true; }
  finally { versionQuery = false; renderVersionPicker(); }
}
async function selectMakerVersion(event) {
  const version = event.target.value;
  event.target.value = '';
  if (version === 'check') return loadVersions();
  if (!version || updateSubmitting || state.update?.status === 'running') return;
  const downgrade = versionCatalog?.downgrades?.includes(version);
  const accepted = await consoleConfirm({
    title: downgrade ? '降级 Maker MCP？' : '更新 Maker MCP？',
    message: state.version + ' → ' + version +
      (version.includes('-') ? '\n这是测试版本。' : '') +
      '\n将更新本机已支持的 AI 客户端 MCP 配置。完成后需重新连接 MCP；当前会话不会自动中断。',
    confirmText: downgrade ? '确认降级' : '确认更新',
  });
  if (!accepted) return;
  updateSubmitting = true; renderVersionPicker();
  try { state.update = await api('/api/update',{method:'POST',body:{version}}); }
  catch (error) { notify(error.message); }
  finally { updateSubmitting = false; renderVersionPicker(); }
}
let detail = null;
let preview = null;
let previewError = '';
let previewLoading = false;
let previewProbeFailures = 0;
let previewMenuOpen = false;
let previewMenuDraft = null;
let runtimeCardTargetOverride = null;
const previewModePrefs = new Map();
function openPendingWebPreviewTab() {
  if (typeof window === 'undefined' || typeof window.open !== 'function') return null;
  try {
    return window.open('/web-preview/pending', '_blank');
  } catch {
    return null;
  }
}
function closePendingWebPreviewTab(win) {
  if (!win) return;
  try {
    if (!win.closed) win.close();
  } catch {}
}
function navigatePendingWebPreview(url, preOpenedWin) {
  try {
    if (preOpenedWin && !preOpenedWin.closed) {
      try { preOpenedWin.opener = null; } catch {}
      preOpenedWin.location.replace(url);
      return true;
    }
  } catch {}
  return false;
}
async function finishWebPreviewStart(task, preOpenedWin, key, epoch) {
  if (offline || disposed) return false;
  if (!task || task.status === 'running') {
    if (selectionMatches(key,epoch))
      notify('暂时无法确认 Web 预览是否启动，请在「本地预览」查看状态。','warning');
    return false;
  }
  if (task.status !== 'succeeded') return false;
  let url = safeLocalWebPreviewUrl(nestedResult(task)?.preview_url);
  if (!url) {
    try {
      const status = await api(projectPath(key,'/preview'));
      if (status.process_alive === true && status.target === 'web') {
        url = safeLocalWebPreviewUrl(status.preview_url);
        if (url && selectionMatches(key,epoch)) {
          preview = status;
          previewError = '';
        }
      }
    } catch {}
  }
  if (offline || disposed) return false;
  if (url && navigatePendingWebPreview(url, preOpenedWin)) return true;
  if (selectionMatches(key,epoch)) notify(url
    ? 'Web 预览已就绪，请点击「打开 Web 预览」。'
    : 'Web 预览任务已完成，但未取得可用地址，请重新检测预览状态。','warning');
  return false;
}
const PREVIEW_PROBE_RETRY_LIMIT = 3;
const settledTaskRefresh = new Set();
const settledTaskPending = new Map();
const logViews = new Map();
const validationViews = new Map();
let validationTimer;
const validationImages = [];
let validationImageLoading = null;
const validationImageObserver = typeof IntersectionObserver === 'function' ?
  new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      validationImageObserver.unobserve(entry.target);
      if (entry.target.dataset.discarded || entry.target.src || entry.target.dataset.queued) return;
      entry.target.dataset.queued = 'true';
      validationImages.push(entry.target);
    });
    loadValidationImages();
  },{rootMargin:'300px'}) : null;
function loadValidationImages() {
  if (validationImageLoading || !validationActive()) return;
  while (validationImages.length) {
    const image = validationImages.shift();
    delete image.dataset.queued;
    if (image.dataset.discarded) continue;
    if (!image.isConnected || image.dataset.project !== selected) {
      validationImageObserver?.observe(image);
      continue;
    }
    validationImageLoading = image;
    image.loading = 'eager';
    image.src = image.dataset.source;
    return;
  }
}
function finishValidationImage(image) {
  if (validationImageLoading === image) validationImageLoading = null;
  loadValidationImages();
}
const validationRunId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function validationView() {
  if (!validationViews.has(selected)) validationViews.set(selected,{
    runs:[],entries:new Map(),nextCursor:'',paged:false,scrollTop:0,
    initialized:false,listRequest:0,request:0,loading:false,detailLoading:false,warnings:[],error:''
  });
  return validationViews.get(selected);
}
function validationEntry(id, view = validationView()) {
  if (!validationRunId(id)) return null;
  if (!view.entries.has(id)) view.entries.set(id,{
    cursor:0,runtime:'',prepare:'',json:'',truncated:false,errors:[],clearedPrepare:'',clearedJson:''
  });
  return view.entries.get(id);
}
function validationChronology(view = validationView()) {
  return [...view.runs].sort((a,b) => String(b.started_at).localeCompare(String(a.started_at)) ||
    b.run_id.localeCompare(a.run_id));
}
function validationActive() {
  return !disposed && !offline && !document.hidden && page === 'build' &&
    currentProject()?.valid && logView().tab === 'validate';
}
function syncValidationPolling() {
  if (!validationActive()) {
    clearTimeout(validationTimer); validationTimer = undefined;
    return;
  }
  loadValidationImages();
  if (validationTimer !== undefined) return;
  validationTimer = setTimeout(() => {
    validationTimer = undefined;
    if (!validationActive()) return;
    void refreshValidation();
    syncValidationPolling();
  },5000);
}
function boundedValidationText(value) {
  const original = String(value || '');
  const tail = original.slice(-65536).split('\n').slice(-1000).join('\n');
  return {text:tail,truncated:tail.length < original.length};
}
function validationStatus(run) {
  return ({running:'采集中',finished:'已结束',incomplete:'不完整'})[run?.status] || '未知';
}
function validationVisibleText(entry) {
  if (!entry) return '';
  const logs = validationLogContent(entry);
  const prepare = filteredLogText(logs.prepare), runtime = filteredLogText(logs.runtime);
  const json = entry.json === entry.clearedJson ? '' : entry.json;
  return [
    entry.truncated ? '日志已截断，仅显示有界片段。' : '',
    ...entry.errors,
    prepare ? '准备日志\n' + prepare : '',
    runtime ? 'Runtime / Lua 日志\n' + runtime : '',
    json ? 'JSON\n' + json : ''
  ].filter(Boolean).join('\n\n');
}
function validationLogContent(entry) {
  if (!entry) return {prepare:'',runtime:''};
  return {
    prepare:entry.clearedPrepare && entry.prepare.startsWith(entry.clearedPrepare)
      ? entry.prepare.slice(entry.clearedPrepare.length) : entry.prepare,
    runtime:entry.runtime
  };
}
async function refreshValidation(options = {}) {
  if (!validationActive()) return;
  const key = selected, epoch = selectionEpoch, viewEpochAtStart = viewEpoch;
  const view = validationView();
  if (view.loading && view.listEpoch === epoch) return;
  if (options.more && !view.nextCursor) return;
  const request = ++view.listRequest;
  const matches = () => selectionMatches(key,epoch) && viewEpoch === viewEpochAtStart &&
    validationActive() && request === view.listRequest;
  view.loading = true; view.listEpoch = epoch; view.error = '';
  renderConsoleLogs();
  try {
    const result = await api(projectPath(key,'/validation') +
      (options.more ? '?before=' + encodeURIComponent(view.nextCursor) : ''));
    if (!matches()) return;
    if (!Array.isArray(result.runs)) throw new Error('Validate 历史格式无效');
    const incoming = result.runs.filter(run => validationRunId(run.run_id));
    const merged = new Map((options.more ? [...view.runs,...incoming] : [...incoming,...view.runs])
      .map(run => [run.run_id,run]));
    // Keep older loaded pages while refreshing the newest summaries.
    incoming.forEach(run => merged.set(run.run_id,run));
    view.runs = Array.from(merged.values());
    if (options.more || !view.paged) view.nextCursor = validationRunId(result.next_cursor) ? result.next_cursor : '';
    if (options.more) view.paged = true;
    view.warnings = Array.isArray(result.warnings) ? result.warnings : [];
    view.initialized = true;
    // Summary pagination is independent of the bounded evidence reader.
    view.loading = false;
    await loadValidationEvidence();
  } catch (error) {
    if (matches()) {
      view.error = error.message;
      if (options.more) view.paged = false;
    }
  } finally {
    if (request === view.listRequest) view.loading = false;
    if (matches()) renderConsoleLogs();
  }
}
async function loadValidationEvidence() {
  if (!validationActive()) return;
  const key = selected, epoch = selectionEpoch, viewAtStart = viewEpoch;
  const view = validationView();
  if (view.detailLoading && view.detailEpoch === epoch) return;
  const request = ++view.request;
  const matches = () => selectionMatches(key,epoch) && viewEpoch === viewAtStart &&
    validationActive() && view.request === request;
  const visited = new Set();
  const needsEvidence = run => {
    const entry = validationEntry(run.run_id,view);
    return !visited.has(run.run_id) && (run.status === 'running' || entry.errors.length || entry.pendingLogs ||
      entry.signature !== JSON.stringify(run));
  };
  view.detailLoading = true; view.detailEpoch = epoch;
  renderConsoleLogs();
  try {
    // Two evidence reads leave slots for a thumbnail and independent summary pagination.
    while (matches()) {
      const run = validationChronology(view).find(needsEvidence);
      if (!run) break;
      visited.add(run.run_id);
      await loadValidationRound(key,view,run,matches);
      if (matches()) renderConsoleLogs();
    }
  } finally {
    if (request === view.request) view.detailLoading = false;
    if (matches()) renderConsoleLogs();
  }
}
async function loadValidationRound(key,view,run,matches) {
  const id = run.run_id, entry = validationEntry(id,view);
  const base = projectPath(key,'/validation/' + encodeURIComponent(id));
    const results = await Promise.allSettled([api(base), api(base + '/prepare')]);
    if (!matches()) return;
    results.push(...await Promise.allSettled([api(base + '/logs?cursor=' + entry.cursor)]));
    if (!matches()) return;
    entry.revision = (entry.revision || 0) + 1;
    entry.errors = [];
    const [detail,prepare,logs] = results;
    results.forEach((result,index) => {
      if (result.status === 'rejected') entry.errors.push(
        ['详情','准备日志','Runtime / Lua 日志'][index] + '读取失败：' + result.reason.message);
    });
    if (detail.status === 'fulfilled') {
      const data = detail.value;
      if (data.run?.run_id !== id || data.run.project_realpath !== currentProject()?.path) {
        entry.errors.push('Validate 详情与当前调用或项目不一致');
      } else {
        entry.data = data;
        const bounded = boundedValidationText(JSON.stringify({
          invocation:data.invocation,result:data.result,report:data.report
        },null,2));
        entry.json = (bounded.truncated ? 'JSON 已截断\n' : '') + bounded.text;
        view.runs = view.runs.map(run => run.run_id === id ? data.run : run);
      }
    }
    if (prepare.status === 'fulfilled') {
      const bounded = boundedValidationText(prepare.value.text);
      entry.prepare = bounded.text;
      entry.truncated ||= bounded.truncated || Boolean(prepare.value.truncated);
    }
    if (logs.status === 'fulfilled') {
      const data = logs.value;
      if (Array.isArray(data.logs) && Number.isSafeInteger(data.next_cursor) && data.next_cursor >= entry.cursor) {
        const added = data.logs.filter(row => Number.isSafeInteger(row.cursor) && row.cursor > entry.cursor)
          .map(row => String(row.text || '')).join('\n');
        const bounded = boundedValidationText([entry.runtime,added].filter(Boolean).join('\n'));
        entry.runtime = bounded.text;
        entry.truncated ||= bounded.truncated || Boolean(data.truncated);
        entry.cursor = data.next_cursor;
        entry.pendingLogs = Boolean(data.truncated) && added.length > 0;
      } else entry.errors.push('Runtime / Lua 日志游标无效');
    }
    if (!entry.errors.length) entry.signature = JSON.stringify(view.runs.find(run => run.run_id === id));
}
function clearValidationDisplay() {
  const view = validationView();
  view.listRequest++; view.loading = false;
  view.request++; view.detailLoading = false;
  view.entries.forEach(entry => {
    entry.revision = (entry.revision || 0) + 1;
    entry.runtime = ''; entry.clearedPrepare = entry.prepare; entry.clearedJson = entry.json;
    entry.imageCleared = Boolean(entry.data?.artifacts?.some(artifact =>
      artifact.kind === 'screenshot' && artifact.id === 'screenshot.png'));
    if (entry.image) {
      entry.image.dataset.discarded = 'true';
      validationImageObserver?.unobserve(entry.image);
    }
    entry.truncated = false; entry.errors = []; entry.image = null; entry.imageError = false;
  });
  for (let i = validationImages.length - 1; i >= 0; i--) {
    if (!validationImages[i].dataset.discarded) continue;
    delete validationImages[i].dataset.queued;
    validationImages.splice(i,1);
  }
}
function validationSection(entry, runId, id, title) {
  entry.sections ||= new Map();
  if (!entry.sections.has(id)) {
    const section = node(id === 'screenshot' ? 'section' : 'details',undefined,'validation-evidence');
    section.dataset.key = selected + ':' + runId + ':' + id;
    section.dataset.evidence = id;
    if (id !== 'screenshot') section.open = false;
    const heading = node(id === 'screenshot' ? 'h3' : 'summary');
    heading.append(node('span',title,'validation-evidence-title'));
    const preview = node('span',undefined,'validation-preview');
    if (id !== 'screenshot') heading.append(preview);
    section.append(heading);
    const body = node('div',undefined,'validation-evidence-body');
    section.append(body);
    entry.sections.set(id,{section,body,preview});
  }
  return entry.sections.get(id);
}
function renderValidationEvidence(entry, run) {
  const feed = node('div',undefined,'validation-feed');
  if (!entry) return feed;
  if (entry.truncated) feed.append(node('p','日志已截断，仅显示有界片段。','pending'));
  entry.errors.forEach(error => feed.append(node('p',error,'bad')));
  const log = (id,title,value) => {
    if (!value) return;
    const visible = id === 'json' ? value : filteredLogText(value);
    const display = visible || '当前筛选无匹配日志';
    const block = validationSection(entry,run.run_id,id,title);
    block.preview.textContent = display.trimEnd().split('\n').slice(-3).join('\n');
    if (!block.output) {
      block.output = node('pre');
      block.output.addEventListener('scroll',() => {
        if (!block.output.isConnected || !block.section.open) return;
        block.scrollTop = block.output.scrollTop; block.scrollLeft = block.output.scrollLeft;
      });
      block.body.append(block.output);
    }
    if (block.value !== display) {
      const top = block.output.scrollTop, left = block.output.scrollLeft;
      block.output.replaceChildren(renderLogLines(display));
      block.output.scrollTop = top; block.output.scrollLeft = left;
      block.value = display;
    }
    block.output.className = 'validation-log' + (logView().wrap ? ' wrap' : '');
    feed.append(block.section);
  };
  const {prepare} = validationLogContent(entry);
  log('prepare','准备日志',prepare);
  log('runtime','Runtime / Lua 日志',entry.runtime);
  const screenshot = validationSection(entry,run.run_id,'screenshot','截图');
  const data = entry.data;
  const available = data?.run.status !== 'running' &&
    data?.artifacts?.some(artifact => artifact.kind === 'screenshot' && artifact.id === 'screenshot.png');
  const key = selected, id = run.run_id;
  const visible = () => selected === key && validationActive();
  if (available && !entry.image && !entry.imageError && !entry.imageCleared) {
    const image = node('img');
    image.alt = 'Validate 截图'; image.className = 'validation-screenshot'; image.loading = 'lazy';
    image.dataset.project = key;
    image.dataset.source = projectPath(key,'/validation/' + encodeURIComponent(id) + '/screenshot.png');
    image.addEventListener('load',() => finishValidationImage(image));
    image.addEventListener('error',() => {
      finishValidationImage(image);
      if (entry.image !== image) return;
      entry.image = null; entry.imageError = true;
      if (visible()) renderConsoleLogs();
    });
    entry.image = image;
    if (validationImageObserver) validationImageObserver.observe(image);
    else image.src = image.dataset.source;
  }
  const content = [];
  if (available && entry.image) {
    const link = node('a');
    link.href = entry.image.dataset.source; link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label','查看截图原图'); link.append(entry.image);
    content.push(link);
  } else {
    const message = entry.imageCleared ? '截图已清理显示' : entry.imageError ? '截图读取失败' :
      data?.result?.mode === 'validate' ? '本轮未请求截图' :
      run.status === 'running' ? '等待截图采集完成' :
      !data ? '截图记录尚未读取' : '本轮未收集到截图';
    content.push(node('p',message,entry.imageError ? 'bad' : 'muted'));
    if (available && (entry.imageError || entry.imageCleared)) {
      content.push(button('重载截图',() => {
        if (!visible()) return;
        entry.imageError = false; entry.imageCleared = false; renderConsoleLogs();
      },{icon:'refresh'}));
    }
  }
  screenshot.body.replaceChildren(...content);
  feed.append(screenshot.section);
  log('json','调用参数与原始 JSON',entry.json === entry.clearedJson ? '' : entry.json);
  return feed;
}
function renderValidationPanel() {
  const view = validationView();
  const panel = node('div',undefined,'validation-panel');
  panel.dataset.project = selected;
  const history = node('div',undefined,'validation-history');
  history.append(node('span',view.runs.length ? view.runs.length + ' 轮 Validate' :
    view.loading ? '读取中…' : '暂无 Validate 调用','muted'));
  panel.append(history);
  if (view.error) panel.append(node('p',view.error,'bad'));
  if (view.warnings.length) panel.append(node('p',boundedValidationText(view.warnings.join('\n')).text,'pending'));
  const runs = validationChronology(view);
  panel.dataset.firstRun = runs[0]?.run_id || '';
  runs.forEach(run => {
    const entry = validationEntry(run.run_id,view);
    const renderKey = JSON.stringify([run,entry.revision,entry.imageError,entry.imageCleared,
      logView().wrap,logFilters()]);
    if (entry.round && entry.renderKey === renderKey) {
      panel.append(entry.round);
      return;
    }
    const round = node('article',undefined,'validation-round');
    round.dataset.validationRun = run.run_id;
    const time = node('time',new Date(run.started_at).toLocaleString(),'validation-time');
    time.dateTime = run.started_at; time.title = run.run_id;
    round.append(time);
    const status = node('div',undefined,'validation-status');
    status.append(node('span','采集状态：' + validationStatus(run),run.status === 'incomplete' ? 'pending' : 'muted'),
      node('span','阶段：' + text(run.phase)),
      node('span','游戏结果：' + text(run.game_result,'未提供')));
    round.append(status);
    if (run.result) round.append(node('span','采集结果：' + run.result,'muted'));
    const warnings = [entry.data?.warnings,entry.data?.result?.warnings]
      .flatMap(items => Array.isArray(items) ? items : []);
    if (warnings.length) round.append(node('p',boundedValidationText(warnings.join('\n')).text,'pending'));
    round.append(renderValidationEvidence(entry,run));
    entry.round = round; entry.renderKey = renderKey;
    panel.append(round);
  });
  if (view.nextCursor) panel.append(button('加载更早记录',
    () => void refreshValidation({more:true}),{disabled:view.loading,loading:view.loading}));
  const key = selected;
  panel.addEventListener('scroll',() => {
    if (selected !== key || !panel.isConnected) return;
    view.scrollTop = panel.scrollTop;
    if (panel.scrollHeight - panel.scrollTop - panel.clientHeight < 80 &&
      view.nextCursor && !view.loading)
      void refreshValidation({more:true});
  });
  return panel;
}
function logView() {
  if (!logViews.has(selected)) logViews.set(selected,{tab:'build',runtime:'',console:'',loading:false,consoleLoading:false,wrap:false,cleared:{},filters:{}});
  return logViews.get(selected);
}
function logFilters() {
  const view = logView();
  return view.filters[view.tab] ||= {info:true,warning:true,error:true};
}
function selectLog(tab) {
  logView().tab = tab;
  renderConsoleLogs();
  syncValidationPolling();
  if (tab === 'validate') void refreshValidation();
  if (tab === 'console') void loadConsoleLogs();
  $('console-logs')?.scrollIntoView({block:'nearest'});
}
function consoleLogSnapshot() {
  const view = logView();
  if (view.tab === 'runtime') return {id:view.runtimeId || 'runtime',output:view.runtime,details:'',notice:view.runtimeNotice || ''};
  if (view.tab === 'console') return {id:view.consoleId || 'console',output:view.console || '',details:'',notice:view.consoleNotice || ''};
  const task = tasksFor(selected).find(t => t.action === (view.tab === 'lua' ? 'lua-lsp.check' : view.tab === 'qrcode' ? 'qrcode' : 'build'));
  if (!task) return {id:'',output:'',details:''};
  const result = nestedResult(task);
  return {id:task.id,output:task.output || '',details:[Array.isArray(result?.issues) ? result.issues.join('\n') : '',
    task.error, task.result ? text(task.result) : ''].filter(Boolean).join('\n\n')};
}
function clearConsoleLogs() {
  const view = logView();
  if (view.tab === 'validate') {
    clearValidationDisplay(); renderConsoleLogs(); return;
  }
  view.cleared[view.tab] = consoleLogSnapshot();
  renderConsoleLogs();
}
function consoleLogContent() {
  const view = logView(), snapshot = consoleLogSnapshot(), cleared = view.cleared[view.tab];
  let {output,details} = snapshot;
  if (cleared && cleared.id === snapshot.id) {
    if (output.startsWith(cleared.output)) output = output.slice(cleared.output.length);
    if (details === cleared.details) details = '';
  }
  return [output,details].filter(Boolean).join('\n\n');
}
function consoleLogText() {
  const view = logView();
  if (view.tab === 'validate') return validationChronology().map(run => {
    const output = validationVisibleText(validationEntry(run.run_id));
    return output ? run.started_at + ' · ' + run.run_id + '\n' + output : '';
  }).filter(Boolean).join('\n\n') || (validationView().runs.length ? '暂无显示内容' : '暂无 Validate 调用');
  if (view.tab === 'runtime' && view.loading) return '正在读取运行时日志…';
  if (view.tab === 'console' && view.consoleLoading) return '正在读取控制台日志…';
  const snapshot = consoleLogSnapshot(), cleared = view.cleared[view.tab];
  const notice = cleared?.id === snapshot.id && cleared.notice === snapshot.notice ? '' : snapshot.notice;
  const content = consoleLogContent();
  if (content) return [notice,filteredLogText(content) || '当前筛选无匹配日志'].filter(Boolean).join('\n');
  if (notice) return notice;
  if (view.cleared[view.tab]?.id === snapshot.id) return '日志已清理';
  return view.tab === 'runtime'
    ? '点击刷新读取运行时日志'
    : view.tab === 'console'
      ? '点击刷新读取控制台日志'
      : snapshot.id ? '等待任务输出' : '暂无日志';
}
function explicitLogLevel(line) {
  const level = value => {
    if (typeof value !== 'string') return null;
    if (/^(?:error|fatal|critical|panic)$/i.test(value)) return 'error';
    if (/^warn(?:ing)?$/i.test(value)) return 'warning';
    if (/^(?:info|debug|trace|notice|log)$/i.test(value)) return 'info';
    return null;
  };
  const prefix = /^\s*(?:\[(?!(?:ERROR|FATAL|CRITICAL|PANIC|WARN|WARNING|INFO|DEBUG|TRACE|NOTICE|LOG)\])[^\]\r\n]+\]\s*)*/i;
  const message = line.replace(prefix,'');
  if (message.startsWith('{')) {
    try {
      const entry = JSON.parse(message);
      const structured = level(entry?.l ?? entry?.level ?? entry?.severity);
      if (structured) return structured;
    } catch (_) {}
  }
  const marker = /^(?:\[(ERROR|FATAL|CRITICAL|PANIC|WARN|WARNING|INFO|DEBUG|TRACE|NOTICE|LOG)\]|(ERROR|FATAL|CRITICAL|PANIC|WARN|WARNING|INFO|DEBUG|TRACE|NOTICE|LOG)(?=\s|:|\||$))/i.exec(message);
  return level(marker?.[1] || marker?.[2]);
}
function logLineSeverity(line) {
  const explicit = explicitLogLevel(line);
  if (explicit) return explicit;
  if (/\b(?:error|fatal)\b|失败|错误|异常/i.test(line)) return 'error';
  if (/\bwarn(?:ing)?\b|警告|注意/i.test(line)) return 'warning';
  return 'info';
}
function logLineClass(line) {
  const severity = logLineSeverity(line);
  return 'log-line' + (severity === 'info' ? '' : ' log-' + severity);
}
function logRows(output) {
  if (!output) return [];
  let previous = 'info';
  return String(output).split('\n').map(text => {
    // Keep traceback continuations with their preceding severity when filtering.
    const severity = explicitLogLevel(text) ||
      (/^\s*$|^\s+|^stack traceback:|^at \S/.test(text) ? previous : logLineSeverity(text));
    previous = severity;
    return {text,severity};
  });
}
function filteredLogText(output) {
  const filters = logFilters();
  const rows = logRows(output).filter(row => filters[row.severity]);
  return rows.some(row => row.text.trim()) ? rows.map(row => row.text).join('\n') : '';
}
function renderLogFilters() {
  const group = node('div',undefined,'console-log-filters');
  group.setAttribute('role','group'); group.setAttribute('aria-label','日志类型筛选');
  const filters = logFilters(), counts = {info:0,warning:0,error:0};
  const content = logView().tab === 'validate' ? validationView().runs.flatMap(run =>
    Object.values(validationLogContent(validationEntry(run.run_id)))) :
    [consoleLogContent()];
  content.forEach(output => logRows(output).forEach(row => {
    if (row.text.trim()) counts[row.severity]++;
  }));
  [['info','普通'],['warning','警告'],['error','错误']].forEach(([level,label]) => {
    const control = button(label,() => {
      filters[level] = !filters[level]; renderConsoleLogs();
    },{icon:level,className:'log-filter log-filter-' + level,focus:'log-filter-' + level});
    control.dataset.level = level;
    control.setAttribute('aria-label',label + '日志');
    control.setAttribute('aria-pressed',String(filters[level]));
    control.setAttribute('aria-controls','console-log-output');
    control.title = (filters[level] ? '隐藏' : '显示') + label + '日志（' + counts[level] + ' 行）';
    control.append(node('span',String(counts[level]),'log-count'));
    group.append(control);
  });
  return group;
}
function renderLogLines(output) {
  const fragment = document.createDocumentFragment();
  const rows = logRows(output);
  rows.forEach((row,index) => {
    fragment.append(node('span',row.text,'log-line' + (row.severity === 'info' ? '' : ' log-' + row.severity)));
    if (index < rows.length - 1) fragment.append(document.createTextNode('\n'));
  });
  return fragment;
}
function renderConsoleLogs() {
  const host = $('console-logs');
  if (!host) return;
  const view = logView();
  const previous = $('console-log-output');
  const sameProject = previous?.dataset.project === selected;
  const top = previous?.scrollTop || 0, left = previous?.scrollLeft || 0;
  // Keep the visible round stable even when earlier evidence is filled over several redraws.
  const anchor = sameProject && top > 0 &&
    Array.from(previous.querySelectorAll('[data-validation-run]'))
      .find(round => round.getBoundingClientRect().bottom > previous.getBoundingClientRect().top);
  const anchorOffset = anchor ?
    anchor.getBoundingClientRect().top - previous.getBoundingClientRect().top : 0;
  const toolbar = node('div',undefined,'console-log-toolbar');
  const tabs = node('div',undefined,'console-log-tabs');
  tabs.setAttribute('role','tablist');
  [['build','构建日志'],['lua','Lua 检查'],['runtime','Runtime 日志'],['console','控制台日志'],['qrcode','二维码'],['validate','Validate']].forEach(([id,label]) => {
    const tab = button(label,() => {
      selectLog(id);
      if (id === 'runtime' && !view.runtime && !view.loading) void loadLogs();
    });
    tab.setAttribute('role','tab'); tab.setAttribute('aria-selected',String(view.tab === id));
    tab.setAttribute('aria-controls','console-log-output'); tabs.append(tab);
  });
  const actions = node('div',undefined,'actions');
  const wrap = node('label','自动换行','theme');
  const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.checked = view.wrap;
  checkbox.addEventListener('change',() => { view.wrap = checkbox.checked; renderConsoleLogs(); }); wrap.append(checkbox);
  const loading = view.tab === 'validate'
    ? validationView().loading || validationView().detailLoading
    : view.tab === 'console'
      ? view.consoleLoading
      : view.loading;
  actions.append(wrap,button(loading ? '读取中' : '刷新',() => {
    if (view.tab === 'validate') void refreshValidation();
    else if (view.tab === 'runtime') void loadLogs();
    else if (view.tab === 'console') void loadConsoleLogs();
    else void pollState().then(renderConsoleLogs).catch(e=>notify(e.message));
  },{icon:'refresh',iconOnly:true,className:'icon-button',loading,disabled:offline || loading}),
    button('清理日志',clearConsoleLogs,{icon:'trash',iconOnly:true,className:'icon-button',disabled:loading}),
    button('复制',async () => { try { await navigator.clipboard.writeText(consoleLogText()); announce('日志已复制'); } catch (_) { notify('复制失败，请手动选择日志复制'); } },{icon:'copy',iconOnly:true,className:'icon-button'}));
  toolbar.append(node('h2','日志'),actions);
  const output = view.tab === 'validate' ? renderValidationPanel() :
    node('pre',undefined,'console-log-output' + (view.wrap ? ' wrap' : ''));
  if (view.tab !== 'validate') output.append(renderLogLines(consoleLogText()));
  output.id = 'console-log-output'; output.setAttribute('role','tabpanel'); output.tabIndex = 0;
  replace(host,[toolbar,tabs,renderLogFilters(),output]);
  if (view.tab === 'validate') {
    output.scrollTop = sameProject ? top : validationView().scrollTop;
    if (anchor) {
      const restored = Array.from(output.querySelectorAll('[data-validation-run]'))
        .find(round => round.dataset.validationRun === anchor.dataset.validationRun);
      if (restored)
        output.scrollTop += restored.getBoundingClientRect().top -
          output.getBoundingClientRect().top - anchorOffset;
    }
    validationView().entries.forEach(entry => entry.sections?.forEach(block => {
      if (!block.output?.isConnected || !block.section.open) return;
      block.output.scrollTop = block.scrollTop || 0; block.output.scrollLeft = block.scrollLeft || 0;
    }));
  } else output.scrollTop = top;
  output.scrollLeft = left;
  syncValidationPolling();
}
let git = null;
let gitError = '';
let gitLoading = false;
let gitPull = null;
let gitPulling = false;
let gitPullRequest = 0;
let commitRequest = 0;
let selectedCommitHash = '';
let gitDetailOpen = false;
let gitDetailExpanded = false;
let currentGitGraph = null;
const expandedGitGroups = new Set();
let gitDisplayHashes = new Map();
const gitCommitCache = new Map();
let pollTimer;
let activityTimer;
let polling = false;
let offline = false;
let shutdownPending = false;
let disposed = false;
let lastActivitySent = -Infinity;
let lastUserActivitySent = -Infinity;
const requests = new Set();
const offlineMessage = '制造工作台已关闭，请通过 Maker 重新打开制造工作台。未确认的任务结果需要核对，不要重复提交。';
let lastStateError = '';
let buildChecksLua = true;
try { buildChecksLua = localStorage.getItem('maker-console-build-lua-check') !== 'off'; } catch (_) {}
const pending = new Set();
const pendingActions = new Map();
const pluginSessions = new Map();
const acceptedTasks = new Map();
const pendingReports = new Map();
const offeredReports = new Set();
function offerIssueReport(task) {
  if (!task.reportOffer || task.report || offeredReports.has(task.reportOffer.fingerprint)) return;
  pendingReports.set(task.id,task);
  if (pendingReports.size > 100) pendingReports.delete(pendingReports.keys().next().value);
}
function showPendingIssueReport() {
  if (offline || disposed || consoleDialogOpen()) return;
  const task = Array.from(pendingReports.values()).find(item => item.projectKey === selected);
  if (!task) return;
  pendingReports.delete(task.id);
  if (offeredReports.has(task.reportOffer.fingerprint)) return;
  offeredReports.add(task.reportOffer.fingerprint);
  void openConsoleDialog({
    mode: 'confirm',
    title: '提交问题反馈？',
    message: (task.action.startsWith('preview.') ? '本地预览遇到异常。' : '操作遇到异常。') +
      '是否提交问题反馈，帮助我们定位修复？将附带脱敏后的错误、日志和环境信息。',
    confirmText: '确认提交',
    onAccept: async () => {
      try {
        const updated = await api('/api/tasks/' + encodeURIComponent(task.id) + '/report',{
          method:'POST',body:{consent:true}
        });
        rememberTask(updated);
        const index = state.tasks.findIndex(item => item.id === updated.id);
        if (index >= 0) state.tasks[index] = updated;
        if (updated.projectKey === selected) { updateChrome(); updateBuild(); notify('正在提交问题反馈…','info'); }
      } catch (error) { notify('问题反馈未提交：' + error.message); }
    },
  });
}
const windowDrafts = new Map();
const handledBuildErrorTasks = new Set();
const pendingBuildErrorTasks = new Map();
function trimBuildErrorLog(rawText, maxChars = 12000) {
  const normalized = String(rawText || '').trim();
  if (normalized.length <= maxChars) return normalized;
  const head = normalized.slice(0, Math.floor(maxChars * 0.35)).trimEnd();
  const tail = normalized.slice(-Math.floor(maxChars * 0.6)).trimStart();
  return head + '\n\n...（中间日志已省略，共 ' + normalized.length + ' 字符）...\n\n' + tail;
}
function isLuaCheckFailure(task) {
  if (!task || task.action !== 'lua-lsp.check') return false;
  const result = nestedResult(task);
  if (result?.ready === false) return false;
  return task.status === 'failed' || (result?.errorCount || 0) > 0;
}
function buildErrorCopyPayload(task) {
  const isLuaCheck = task?.action === 'lua-lsp.check';
  const project = state.projects.find(item => item.key === task?.projectKey);
  const title = buildFailureTitle(task);
  const details = trimBuildErrorLog(
    buildFailureDetails(task) || text(task?.error, isLuaCheck ? 'Lua 检查未通过，未返回详细诊断。' : '未知构建错误')
  );
  const lines = [
    isLuaCheck
      ? '我在 TapTap 制造工作台执行 Lua 检查时报错，请帮我定位原因并修复：'
      : '我在 TapTap 制造工作台执行构建时报错，请帮我定位原因并修复：',
    '',
    '项目：' + text(project?.name || project?.path, '当前项目'),
    '摘要：' + title,
    '',
    isLuaCheck ? 'Lua 诊断日志：' : '报错日志：',
    details,
  ];
  return lines.join('\n');
}
async function copyBuildErrorForAi(task, targetButton) {
  const payload = buildErrorCopyPayload(task);
  try {
    if (!navigator?.clipboard?.writeText) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(payload);
    if (targetButton) {
      const originalText = targetButton.dataset?.originalLabel || targetButton.textContent;
      if (targetButton.dataset) targetButton.dataset.originalLabel = originalText;
      const setButtonLabel = (label) => {
        if (typeof targetButton.replaceChildren === 'function') {
          targetButton.replaceChildren(icon('copy'), node('span', label));
        } else {
          targetButton.textContent = label;
        }
      };
      targetButton.classList?.add('is-copied');
      setButtonLabel('已复制报错日志 ✓ 直接粘贴给 AI 即可');
      setTimeout(() => {
        targetButton.classList?.remove('is-copied');
        setButtonLabel(originalText);
      }, 2500);
    }
    notify('已复制构建报错日志，可直接粘贴给 AI 修复。', 'success');
  } catch (_) {
    notify('自动复制失败，请手动选中上方报错日志复制。', 'warning');
  }
}
const SUPPORTED_AGENT_HOSTS = new Set(['cindy']);
function sanitizeAgentHostName(raw) {
  const cleaned = typeof raw === 'string' ? raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 32) : '';
  return cleaned;
}
let requestedAgentHost = sanitizeAgentHostName(initialQuery.get('agent_host') || initialQuery.get('host') || '');
let requestedAgentSupport = (initialQuery.get('agent_support') || '').trim().toLowerCase();
let connectionState = 'pending';
let connectionLastAt = '';
let bridgeSyncingProject = '';
let consoleClosing = false;
let agentConnectGracePending = false;
let agentConnectGraceStarted = false;
let agentConnectGraceTimer;
const knownAgentHosts = new Map();

function agentHostTitle(hostKind, hostName) {
  const explicit = sanitizeAgentHostName(hostName);
  if (explicit) return explicit;
  const normalized = typeof hostKind === 'string' ? hostKind.trim().toLowerCase() : '';
  if (normalized === 'cindy') return 'Cindy';
  if (normalized === 'workbuddy') return 'WorkBuddy';
  if (normalized === 'codex') return 'Codex';
  if (normalized === 'claude') return 'Claude';
  const raw = text(hostKind, '').trim();
  return raw || 'AI';
}
function isSupportedAgentHost(nameOrKind) {
  if (requestedAgentSupport === 'unsupported') return false;
  return SUPPORTED_AGENT_HOSTS.has(String(nameOrKind || '').trim().toLowerCase());
}
function clearAgentConnectGrace() {
  clearTimeout(agentConnectGraceTimer);
  agentConnectGraceTimer = undefined;
  agentConnectGracePending = false;
}
function scheduleAgentConnectGraceIfNeeded() {
  if (agentConnectGraceStarted || !requestedAgentHost || !isSupportedAgentHost(requestedAgentHost)) return;
  if (selected && agentBridgeSessionForProject(selected)) return;
  agentConnectGraceStarted = true;
  agentConnectGracePending = true;
  agentConnectGraceTimer = setTimeout(() => {
    agentConnectGraceTimer = undefined;
    agentConnectGracePending = false;
    renderConnectionBadge();
    if (!offline && !disposed && !polling && selected && !agentBridgeSessionForProject(selected)) {
      void pollState().catch(() => {});
    }
  }, 1200);
}
function agentBridgeSessionForProject(projectKey) {
  const bridge = state.agentBridge;
  if (!bridge || bridge.projectKey !== projectKey || !bridge.session?.sessionId) return null;
  return bridge.session;
}
function renderWorkbenchConnectionBadge() {
  const el = $('connection');
  if (!el) return;
  const name = 'Maker工作台';
  let tone = 'pending';
  let detailTitle = '正在连接 Maker工作台…';
  if (shutdownPending || consoleClosing) {
    tone = 'pending';
    detailTitle = '正在关闭 Maker工作台…';
  } else if (offline || connectionState === 'bad') {
    tone = 'bad';
    detailTitle = offline ? 'Maker工作台已离线' : 'Maker工作台连接失败';
  } else if (connectionState === 'pending') {
    tone = 'pending';
    detailTitle = '正在连接 Maker工作台…';
  } else {
    tone = 'good';
    detailTitle = 'Maker工作台已连接' + (connectionLastAt ? ' · 最近同步：' + connectionLastAt : '');
  }
  el.textContent = name;
  el.className = tone;
  el.title = detailTitle;
  el.setAttribute?.('aria-label', name + '：' + (tone === 'good' ? '已连接' : tone === 'pending' ? '连接中' : '连接失败'));
}
function renderAgentConnectionBadge() {
  const el = $('agent-connection');
  if (!el) return;
  const session = selected ? agentBridgeSessionForProject(selected) : null;
  let name = '未连接AI';
  let tone = 'bad';
  let detailTitle = '未连接 AI 客户端（支持 Cindy 直连，其他客户端可使用「复制给 AI」按钮）';
  let statusWord = '未连接';
  if (session) {
    const hostTitle = agentHostTitle(session.hostKind, session.hostName);
    knownAgentHosts.set(selected, hostTitle);
    clearAgentConnectGrace();
    name = hostTitle;
    if (offline || connectionState === 'bad') {
      tone = 'bad';
      statusWord = '连接失败';
      detailTitle = 'Maker工作台连接断开，' + hostTitle + ' 不可用';
    } else {
      tone = 'good';
      statusWord = '已连接';
      detailTitle = '已连接 ' + hostTitle + '（' + text(session.label, '当前对话') + '）' +
        (connectionLastAt ? ' · 最近同步：' + connectionLastAt : '');
    }
  } else {
    const knownHost = selected ? knownAgentHosts.get(selected) : '';
    const displayHost = knownHost || requestedAgentHost || '';
    if (displayHost && !knownHost && !isSupportedAgentHost(displayHost)) {
      name = displayHost;
      tone = 'unsupported';
      statusWord = '暂未支持';
      detailTitle = displayHost + ' 暂未支持直连（当前支持 Cindy，可使用「复制给 AI」按钮）';
    } else if (offline || connectionState === 'bad') {
      name = displayHost || '未连接AI';
      tone = 'bad';
      statusWord = '连接失败';
      detailTitle = 'Maker工作台连接断开，' + (displayHost || 'AI 客户端') + ' 不可用';
    } else if (
      connectionState === 'pending' ||
      shutdownPending ||
      consoleClosing ||
      (bridgeSyncingProject && bridgeSyncingProject === selected) ||
      agentConnectGracePending
    ) {
      name = displayHost || 'AI对话';
      tone = 'pending';
      statusWord = '连接中';
      detailTitle = '正在连接 ' + (displayHost || 'AI 客户端') + '…';
    } else if (displayHost) {
      name = displayHost;
      tone = 'bad';
      statusWord = '未连接';
      detailTitle = displayHost + ' 未连接或已断开（Maker工作台基础功能正常；在 ' + displayHost + ' 重新打开控制台可恢复直连）';
    }
  }
  el.textContent = name;
  el.className = tone;
  el.title = detailTitle;
  el.setAttribute?.('aria-label', name + '：' + statusWord);
}
function renderConnectionBadge() {
  renderWorkbenchConnectionBadge();
  renderAgentConnectionBadge();
}
function stablePromptDigest(input) {
  const str = String(input || '');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16) + ':' + str.length;
}
function newBridgeRequestKey(prefix, taskId) {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 12)
    : Math.random().toString(36).slice(2, 10);
  const safeTask = String(taskId || 'task').replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 48) || 'task';
  return prefix + ':' + safeTask + ':' + rand;
}
const bridgeDispatchStates = new Map();
const bridgeStateListeners = new Map();
function buildBridgeStateKey(task) {
  if (!task?.projectKey || !task?.id) return '';
  return String(task.projectKey) + '\0' + String(task.id);
}
function getBridgeDispatchState(key) {
  return key ? bridgeDispatchStates.get(key) || null : null;
}
function notifyBridgeStateListeners(key, nextState) {
  const listeners = bridgeStateListeners.get(key);
  if (!listeners) return;
  for (const listener of Array.from(listeners)) {
    if (listener.button && listener.button.isConnected === false) {
      listeners.delete(listener);
      continue;
    }
    listener.update(nextState);
  }
  if (listeners.size === 0) bridgeStateListeners.delete(key);
}
function subscribeBridgeDispatchState(key, sendBtn, update) {
  if (!key) return;
  let listeners = bridgeStateListeners.get(key);
  if (!listeners) {
    listeners = new Set();
    bridgeStateListeners.set(key, listeners);
  }
  for (const listener of Array.from(listeners)) {
    if (listener.button && listener.button.isConnected === false) {
      listeners.delete(listener);
    }
  }
  listeners.add({ button: sendBtn, update });
  while (listeners.size > 8) {
    listeners.delete(listeners.values().next().value);
  }
  while (bridgeStateListeners.size > 100) {
    bridgeStateListeners.delete(bridgeStateListeners.keys().next().value);
  }
}
function setBridgeDispatchState(key, nextState) {
  if (!key) return;
  bridgeDispatchStates.delete(key);
  bridgeDispatchStates.set(key, nextState);
  while (bridgeDispatchStates.size > 100) {
    bridgeDispatchStates.delete(bridgeDispatchStates.keys().next().value);
  }
  notifyBridgeStateListeners(key, nextState);
}
function appendAgentPromptControls(container, opts) {
  const projectKey = opts.projectKey || '';
  const session = projectKey ? agentBridgeSessionForProject(projectKey) : null;
  const copyBtn = opts.copyButton;
  if (!session) {
    if (copyBtn) container.append(copyBtn);
    return null;
  }
  const statusEl = opts.statusEl || node('p', '', 'build-error-bridge-status');
  statusEl.hidden = true;
  const setStatus = (msg, tone = '') => {
    statusEl.textContent = msg;
    statusEl.className = 'build-error-bridge-status' + (tone ? ' is-' + tone : '');
    statusEl.hidden = !msg;
  };
  const labelForSession = (target) => {
    const hostTitle = agentHostTitle(target?.hostKind, target?.hostName);
    const buttonLabel = typeof opts.sendLabel === 'function'
      ? opts.sendLabel(hostTitle, text(target?.label, '当前对话'))
      : '发送到 ' + hostTitle + ' · ' + text(target?.label, '当前对话');
    return { hostTitle, buttonLabel };
  };
  let activeHostTitle = labelForSession(session).hostTitle;
  const stateKey = opts.stateKey || '';
  const applySharedState = (shared, fallbackLabel) => {
    if (!shared) return;
    const title = shared.hostTitle || activeHostTitle;
    if (shared.status === 'sending') {
      sendBtn.disabled = true;
      sendBtn.textContent = '正在发送到 ' + title + '…';
      setStatus(text(shared.message, '正在发送到 ' + title + '…'));
    } else if (shared.status === 'sent') {
      sendBtn.disabled = true;
      sendBtn.classList?.add('is-copied');
      sendBtn.textContent = '已发送到 ' + title + ' ✓';
      setStatus(text(shared.message, '已发送到 ' + title + '，请回到对话查看进度。'), 'ok');
    } else if (shared.status === 'uncertain') {
      sendBtn.disabled = true;
      sendBtn.textContent = '发送状态未确认（请核对 ' + title + '）';
      setStatus(
        text(
          shared.message,
          '发送结果未确认，请先在 ' + title + ' 对话核对是否已收到，避免重复发送。'
        ),
        'warn'
      );
    } else if (shared.status === 'rejected') {
      sendBtn.disabled = false;
      const latest = agentBridgeSessionForProject(projectKey) || session;
      sendBtn.textContent = labelForSession(latest).buttonLabel || fallbackLabel;
      setStatus(text(shared.message, opts.rejectedFallback || '发送被拒绝，可直接复制内容。'), 'err');
    }
  };
  const markUncertain = (message, title = activeHostTitle) => {
    const msg = text(
      message,
      '发送结果未确认，请先在 ' + title + ' 对话核对是否已收到，避免重复发送。'
    );
    const shared = { status: 'uncertain', hostTitle: title, message: msg };
    setBridgeDispatchState(stateKey, shared);
    applySharedState(shared);
    notify('发送状态未确认，请先在 ' + title + ' 对话核对，避免重复发送。', 'warning');
  };
  const sendBtn = button(labelForSession(session).buttonLabel, async () => {
    const existing = getBridgeDispatchState(stateKey);
    if (
      offline ||
      disposed ||
      (existing && (existing.status === 'sending' || existing.status === 'sent' || existing.status === 'uncertain'))
    ) {
      applySharedState(existing);
      return;
    }
    const current = agentBridgeSessionForProject(projectKey);
    if (!current) {
      const msg = '当前项目未连接在线的 ' + activeHostTitle + ' 对话，请先确认连接或直接复制内容。';
      setStatus(msg, 'err');
      notify(msg, 'warning');
      if (!polling) void pollState().catch(() => {});
      return;
    }
    const { hostTitle, buttonLabel } = labelForSession(current);
    activeHostTitle = hostTitle;
    const sendingMsg = typeof opts.sendingMessage === 'function'
      ? opts.sendingMessage(hostTitle)
      : '正在发送到 ' + hostTitle + '…';
    const sendingState = { status: 'sending', hostTitle, message: sendingMsg };
    setBridgeDispatchState(stateKey, sendingState);
    applySharedState(sendingState, buttonLabel);
    try {
      const payloadBody = typeof opts.body === 'function' ? opts.body() : (opts.body || {});
      const res = await api('/api/agent-bridge/dispatch', {
        method: 'POST',
        body: {
          ...payloadBody,
          projectKey,
          sessionId: current.sessionId,
          requestKey: newBridgeRequestKey(opts.requestPrefix || opts.action || 'dispatch', opts.requestSubject || 'prompt'),
          action: opts.action,
        },
      });
      if (res?.status === 'accepted') {
        const defaultSent = typeof opts.sentMessage === 'function'
          ? opts.sentMessage(hostTitle)
          : '已发送到 ' + hostTitle + '，请回到对话查看进度。';
        const sentState = {
          status: 'sent',
          hostTitle,
          message: text(res.message, defaultSent),
        };
        setBridgeDispatchState(stateKey, sentState);
        applySharedState(sentState, buttonLabel);
        notify(
          typeof opts.notifySent === 'function' ? opts.notifySent(hostTitle) : '已发送到 ' + hostTitle + '。',
          'success'
        );
      } else if (res?.status === 'rejected') {
        const msg = text(res.message, opts.rejectedFallback || '发送被拒绝，可直接复制内容。');
        const rejectedState = { status: 'rejected', hostTitle, message: msg };
        setBridgeDispatchState(stateKey, rejectedState);
        applySharedState(rejectedState, buttonLabel);
        notify(msg, 'warning');
        if (!polling) void pollState().catch(() => {});
      } else {
        markUncertain(res?.message, hostTitle);
      }
    } catch (_) {
      markUncertain(undefined, hostTitle);
    }
  }, {
    className: opts.sendClassName || 'primary',
  });
  subscribeBridgeDispatchState(stateKey, sendBtn, (shared) => {
    applySharedState(shared, labelForSession(session).buttonLabel);
  });
  applySharedState(getBridgeDispatchState(stateKey), labelForSession(session).buttonLabel);
  container.append(sendBtn);
  if (copyBtn) container.append(copyBtn);
  if (!opts.statusEl) {
    if (opts.statusHost) opts.statusHost.append(statusEl);
    else container.append(statusEl);
  }
  return { sendBtn, statusEl };
}
function appendBuildErrorAiControls(container, task, opts = {}) {
  const dialogMode = opts.dialogMode === true;
  const session = agentBridgeSessionForProject(task?.projectKey);
  const copyBtn = button(
    dialogMode ? '一键复制报错日志（发给 AI 修复）' : '复制报错日志给 AI',
    () => {
      void copyBuildErrorForAi(task, copyBtn);
    },
    {
      className: dialogMode ? (session ? 'build-error-copy-btn' : 'primary build-error-copy-btn') : '',
      icon: 'copy',
    }
  );
  if (!session) {
    container.append(copyBtn);
    return;
  }
  const targetContainer = dialogMode ? node('div', undefined, 'build-error-actions') : container;
  const statusEl = node('p', '', 'build-error-bridge-status');
  statusEl.hidden = true;
  appendAgentPromptControls(targetContainer, {
    projectKey: task.projectKey,
    stateKey: buildBridgeStateKey(task),
    requestPrefix: 'fix_build_failure',
    requestSubject: task.id,
    action: 'fix_build_failure',
    body: { taskId: task.id },
    copyButton: copyBtn,
    statusEl,
    sendClassName: dialogMode ? 'primary build-error-copy-btn' : 'primary',
    sendLabel: (hostTitle, sessionLabel) =>
      (dialogMode ? '一键发送到 ' : '发送到 ') + hostTitle + ' · ' + sessionLabel,
    sendingMessage: (hostTitle) => '正在将构建报错上下文发送到 ' + hostTitle + '…',
    sentMessage: (hostTitle) => '已发送到 ' + hostTitle + '，请回到对话查看修复进度。',
    notifySent: (hostTitle) => '已将构建报错发送到 ' + hostTitle + '。',
    rejectedFallback: '发送被拒绝，可直接复制报错日志。',
  });
  if (dialogMode) {
    container.append(targetContainer, statusEl);
  } else if (opts.statusHost) {
    opts.statusHost.append(statusEl);
  } else {
    container.append(statusEl);
  }
}
function showBuildFailureDialog(task) {
  if (!task || offline || disposed) return;
  if (task.id && handledBuildErrorTasks.has(task.id)) return;
  if (consoleDialogOpen() || !$('confirm')) {
    if (task.id) {
      pendingBuildErrorTasks.set(task.id, task);
      while (pendingBuildErrorTasks.size > 20) {
        pendingBuildErrorTasks.delete(pendingBuildErrorTasks.keys().next().value);
      }
    }
    return;
  }
  if (task.id) {
    pendingBuildErrorTasks.delete(task.id);
    handledBuildErrorTasks.add(task.id);
    while (handledBuildErrorTasks.size > 100) {
      handledBuildErrorTasks.delete(handledBuildErrorTasks.values().next().value);
    }
  }
  const isLuaCheck = task?.action === 'lua-lsp.check';
  const title = buildFailureTitle(task);
  const details = trimBuildErrorLog(
    buildFailureDetails(task) || text(task?.error, isLuaCheck ? 'Lua 检查未通过，未返回详细诊断日志。' : '构建失败，未返回详细错误日志。')
  );
  const body = node('div', undefined, 'build-error-dialog-body');
  const summary = node('p', title, 'build-error-summary');
  const logPre = node('pre', details, 'build-error-log');
  body.append(summary, logPre);
  appendBuildErrorAiControls(body, task, { dialogMode: true });
  const hasBridge = Boolean(agentBridgeSessionForProject(task.projectKey));
  void openConsoleDialog({
    mode: 'alert',
    title: isLuaCheck ? 'Lua 检查未通过' : '构建失败',
    message: hasBridge
      ? (isLuaCheck
          ? 'Lua 检查发现报错（已阻止构建），可直接发给已连接的 AI 对话修复，或复制后手动粘贴：'
          : '可直接将下方报错发给已连接的 AI 对话，或复制后手动粘贴：')
      : (isLuaCheck
          ? 'Lua 检查发现报错（已阻止构建），复制下方诊断日志发给 AI 可快速修复：'
          : '复制下方报错日志发给 AI，可快速定位并修复问题：'),
    content: body,
    confirmText: '关闭',
  });
}
function showPendingBuildFailureDialog() {
  if (offline || disposed || consoleDialogOpen()) return;
  const task = Array.from(pendingBuildErrorTasks.values()).find(item => item.projectKey === selected);
  if (!task) return;
  showBuildFailureDialog(task);
}
function onConsoleDialogClosed() {
  showPendingBuildFailureDialog();
  showPendingIssueReport();
}
function rememberTask(task) {
  const previous = acceptedTasks.get(task.id);
  acceptedTasks.set(task.id,task);
  if (previous?.report?.status === 'running' && task.report?.status !== 'running' && task.projectKey === selected)
    notify(task.report?.status === 'created' ? '问题反馈已提交，谢谢。' :
      task.report?.status === 'unknown' ? '反馈提交结果未知，请勿重复提交。' :
      '反馈未能自动提交，请检查 GitHub CLI 登录状态及网络。',task.report?.status === 'created' ? 'success' : 'error');
  const projectTasks = Array.from(acceptedTasks.values()).reverse()
    .filter(item => item.projectKey === task.projectKey)
    .sort((a,b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  projectTasks.slice(10).forEach(item => { if (item.status !== 'running') acceptedTasks.delete(item.id); });
  const becameLuaFailure = isLuaCheckFailure(task) && !isLuaCheckFailure(previous);
  if (task.projectKey === selected && ((task.status === 'failed' && previous?.status !== 'failed') || becameLuaFailure)) {
    if (task.action === 'build' || isLuaCheckFailure(task)) {
      showBuildFailureDialog(task);
    } else if (task.action === 'preview.start' || task.action === 'preview.refresh') {
      notify(text(nestedResult(task)?.error || task.error,'本地预览启动失败，请查看运行日志。'));
    }
  }
  while (acceptedTasks.size > 100) {
    const oldest = Array.from(acceptedTasks.values()).find(item => item.status !== 'running');
    if (!oldest) break;
    acceptedTasks.delete(oldest.id);
  }
}
const actionLabels = {
  build: '构建', qrcode: '生成测试二维码', 'lua-lsp.check': 'Lua 检查', 'preview.start': '启动预览',
  'preview.refresh': '刷新预览', 'preview.stop': '停止预览',
  'preview.install': '安装 Runtime', 'preview.update': '更新 Runtime'
};
const statusLabels = {running: '运行中', succeeded: '已完成', failed: '失败', unknown: '结果未知'};
const $ = (id) => document.getElementById(id);
const text = (value, fallback = '未提供') => value === undefined || value === null || value === '' ? fallback :
  typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
const date = (value) => {
  if (!value) return '时间未提供';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? text(value) : new Intl.DateTimeFormat('zh-CN', {
    year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit',
    timeZoneName:'short'
  }).format(d);
};
function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = text(content, '');
  if (className) element.className = className;
  return element;
}
function svgNode(tag, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}
function icon(name) {
  const svg = svgNode('svg', {viewBox:'0 0 24 24', fill:'none', stroke:'currentColor',
    'stroke-width':2, 'stroke-linecap':'round', 'stroke-linejoin':'round', 'aria-hidden':'true', class:'icon'});
  (iconNodes[name] || []).forEach(([tag, attrs]) => svg.append(svgNode(tag, attrs)));
  return svg;
}
function button(label, handler, options = {}) {
  const b = node('button', options.iconOnly ? undefined : label,
    [options.className, options.loading ? 'is-loading' : ''].filter(Boolean).join(' '));
  b.type = 'button';
  b.disabled = Boolean(options.disabled || options.loading);
  b.title = label;
  b.setAttribute('aria-label', label);
  if (options.loading) b.prepend(node('span',undefined,'loading-spinner'));
  else if (options.icon) b.prepend(icon(options.icon));
  if (options.focus) b.dataset.focus = options.focus;
  if (options.loading) b.setAttribute('aria-busy','true');
  b.addEventListener('click', handler);
  return b;
}
function replace(target, children) {
  if (!target) return;
  const opened = new Set(Array.from(target.querySelectorAll('details[open]')).map(d => d.dataset.key));
  const active = target.contains(document.activeElement) ? document.activeElement.dataset.focus : '';
  target.replaceChildren(...children);
  target.querySelectorAll('details').forEach(d => { if (opened.has(d.dataset.key)) d.open = true; });
  if (active) {
    Array.from(target.querySelectorAll('[data-focus]')).find(e => e.dataset.focus === active)?.focus();
  }
}
async function api(path, options = {}) {
  if (!path.startsWith('/api/') || path.includes('\\') || path.includes('#')) throw new Error('请求地址不受信任');
  if (offline || disposed) throw new Error(offlineMessage);
  const controller = options.controller || new AbortController();
  requests.add(controller);
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20000);
  let received = false;
  try {
    const response = await fetch(path, {
      method: options.method || 'GET',
      headers: {'Content-Type':'application/json', ...(options.headers || {})},
      ...(options.body === undefined ? {} : {body:JSON.stringify(options.body)}),
      credentials:'omit', cache:'no-store', redirect:'error', signal:controller.signal
    });
    const data = await response.json();
    received = true;
    if (!response.ok) throw new Error(text(data.error, '请求失败（HTTP ' + response.status + '）'));
    return data;
  } catch (error) {
    if (!received && !disposed) {
      if (offline) throw new Error(offlineMessage);
      throw new Error(options.method === 'POST'
        ? '操作结果尚未确认，请查看任务状态后再决定是否重试。'
        : '请求失败，请重试；制造工作台会继续检查连接。');
    }
    throw error;
  } finally { clearTimeout(timeout); requests.delete(controller); }
}
function handleWorkbenchCommand(command) {
  if (!command || command.type !== 'navigate' || !command.page) return;
  const targetPage = command.page;
  const labels = {
    overview: '项目概览',
    canvas: '自由画布',
    'ui-editor': 'UI 编辑器',
    'svg-editor': 'SVG 编辑器',
    build: '构建与测试',
    git: 'Git 版本管理',
    'project-assets': '项目文件',
    particles: '粒子',
    documents: '文档 / Skill',
    settings: '设置',
    other: '其他',
    projects: '本地项目',
  };
  const label = labels[targetPage] || targetPage;
  const applyNavigation = () => {
    if (targetPage === 'canvas' && (command.templateCategory || command.templateQ)) {
      pendingCanvasTemplateHint = {
        category: command.templateCategory || '',
        q: command.templateQ || '',
      };
    }
    if (targetPage === 'ui-editor' && command.uiFile) {
      pendingUiFile = command.uiFile;
      initialUiProject = selected;
    }
    if (page !== targetPage) {
      navigate(targetPage);
    } else if (targetPage === 'canvas') {
      renderCanvas();
    } else if (targetPage === 'ui-editor') {
      renderUiEditor();
    }
  };
  const uiEditor = typeof uiEditorState === 'function' ? uiEditorState() : null;
  const activeCanvas = canvasFrames.get(selected);
  const switchingUiFile = targetPage === 'ui-editor' && Boolean(command.uiFile);
  const dirtyBlocked =
    (page === 'ui-editor' && (targetPage !== 'ui-editor' || switchingUiFile) && Boolean(uiEditor?.isDirty?.() || uiEditor?.isBusy?.())) ||
    (page === 'canvas' && targetPage !== 'canvas' && Boolean(activeCanvas && (canvasUnsaved(activeCanvas) || canvasPending(activeCanvas))));
  if (dirtyBlocked) {
    notify('AI 已准备「' + label + '」，当前页面有未保存编辑，请确认后切换。', 'warning', {
      label: '前往' + label,
      onClick: applyNavigation,
    });
    return;
  }
  applyNavigation();
  notify('AI 已为你切换到「' + label + '」。', 'good');
}
async function sendActivity(allowHidden = false, force = false, kind = 'user') {
  if (offline || disposed || (!allowHidden && document.hidden)) return;
  const nowMs = Date.now();
  const isHeartbeat = kind === 'heartbeat';
  if (!force && nowMs - (isHeartbeat ? lastActivitySent : lastUserActivitySent) < 30000) return;
  lastActivitySent = nowMs;
  if (!isHeartbeat) lastUserActivitySent = nowMs;
  try {
    const res = await api('/api/activity', {
      method: 'POST',
      body: {
        tabId: workbenchTabId,
        projectKey: selected || null,
        page,
        visible: !document.hidden,
        kind: isHeartbeat ? 'heartbeat' : 'user',
      },
    });
    if (res?.command) handleWorkbenchCommand(res.command);
  } catch (error) {
    if (!disposed) notify(error.message);
  }
}
function sendTabLeave() {
  try {
    const payload = JSON.stringify({ tabId: workbenchTabId });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' && typeof Blob !== 'undefined') {
      if (navigator.sendBeacon('/api/activity/leave', new Blob([payload], { type: 'application/json' }))) return;
    }
    void fetch('/api/activity/leave', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
      credentials: 'omit',
    }).catch(() => {});
  } catch (_) {}
}
function startActivityLease() {
  if (activityTimer || offline || disposed) return;
  activityTimer = setInterval(() => void sendActivity(true, false, 'heartbeat'),60000);
}
function dispose() {
  cleanupParticles();
  stopWinterWatch?.();
  architecturePreview.suspend();
  setMotionVisible(false);
  offline = true;
  disposed = true;
  clearTimeout(pollTimer);
  clearAgentConnectGrace();
  clearTimeout(validationTimer); validationTimer = undefined;
  validationImageObserver?.disconnect(); validationImages.length = 0;
  clearInterval(activityTimer);
  activityTimer = undefined;
  requests.forEach(controller => controller.abort());
  requests.clear();
  pluginSessions.forEach(session => clearTimeout(session.timer));
}
function projectPath(key, suffix = '') { return '/api/projects/' + encodeURIComponent(key) + suffix; }
function currentProject() { return state.projects.find(p => p.key === selected); }
function tasksFor(key) {
  const tasks = new Map(state.tasks.filter(t => t.projectKey === key).map(t => [t.id, t]));
  acceptedTasks.forEach(t => { if (t.projectKey === key && !tasks.has(t.id)) tasks.set(t.id, t); });
  return Array.from(tasks.values()).sort((a,b) => String(b.startedAt).localeCompare(String(a.startedAt))).slice(0,10);
}
function busy(key = selected) { return pending.has(key) || tasksFor(key).some(t => t.status === 'running' || t.report?.status === 'running'); }
function actionBusy(action, key = selected) {
  return pendingActions.get(key) === action ||
    tasksFor(key).some(task => task.action === action && task.status === 'running');
}
function selectionMatches(key, epoch) { return key === selected && epoch === selectionEpoch; }
function getCurrentProject() {
  const project = currentProject();
  if (!project) return null;
  return {
    key: project.key,
    projectid: project.projectid || '',
    name: project.name,
    path: project.path,
    valid: project.valid === true,
    epoch: selectionEpoch
  };
}
const projectListeners = [];
function onProjectChange(listener) { projectListeners.push(listener); }
function currentProjectNotice() {
  const project = currentProject();
  if (!selected) return '';
  if (!project) return 'missing:' + selected;
  return [project.key, project.projectid || '', project.path || '', project.valid ? '1' : '0'].join('\0');
}
function publishProjectChange() {
  const notice = currentProjectNotice();
  if (notice === projectNotice) return false;
  projectNotice = notice;
  selectionEpoch++;
  viewEpoch++;
  commitRequest++;
  $('feedback').hidden = true;
  for (const id of ['confirm','qrcode-confirm','selection-dialog','qrcode-result','git-pull-conflict']) {
    const dialog = $(id);
    if (dialog?.open) dialog.close();
  }
  const project = getCurrentProject();
  for (const listener of projectListeners) {
    try { listener(project); }
    catch (error) { notify(error.message); }
  }
  return true;
}
function notify(message, tone = 'error', action = null) {
  $('feedback-text').textContent = text(message);
  $('feedback').dataset.tone = tone;
  const actionButton = $('feedback-action');
  if (actionButton) {
    if (action && action.label && typeof action.onClick === 'function') {
      actionButton.textContent = action.label;
      actionButton.hidden = false;
      actionButton.onclick = () => {
        $('feedback').hidden = true;
        actionButton.hidden = true;
        action.onClick();
      };
    } else {
      actionButton.hidden = true;
      actionButton.onclick = null;
    }
  }
  $('feedback').hidden = false;
}
function announce(message) {
  $('announcement').hidden = false;
  $('announcement').textContent = message;
}
function setProjectQuery() {
  const url = new URL(location.href);
  url.searchParams.delete('project');
  url.searchParams.delete('checkout');
  projectid = currentProject()?.projectid || '';
  if (projectid) {
    url.searchParams.set('projectid',projectid);
    if (state.projects.filter(p => p.projectid === projectid).length > 1)
      url.searchParams.set('checkout',selected);
  } else url.searchParams.delete('projectid');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}
function projectKeyFromQuery(query) {
  const projectid = query.get('projectid');
  if (!projectid) return query.get('project') || '';
  const matches = state.projects.filter(p => p.projectid === projectid);
  const checkout = query.get('checkout');
  if (checkout) return matches.find(p => p.key === checkout)?.key || '';
  return matches.length === 1 ? matches[0].key : '';
}
function clearGitPullState() {
  gitPull = null;
  gitPulling = false;
  gitPullRequest++;
  selectedCommitHash = '';
  gitDetailOpen = false;
  gitDetailExpanded = false;
  currentGitGraph = null;
  expandedGitGroups.clear();
  gitCommitCache.clear();
  const dialog = $('git-pull-conflict');
  if (dialog?.open) dialog.close();
}
function setStageBreadcrumb(group, label) {
  const stageTitle = $('stage-title');
  if (!stageTitle) return;
  if (typeof stageTitle.replaceChildren === 'function') {
    const groupNode = node('span', group, 'crumb-group');
    const sepNode = node('span', '/', 'crumb-sep');
    sepNode.setAttribute('aria-hidden', 'true');
    const pageNode = node('span', label, 'crumb-page');
    stageTitle.replaceChildren(groupNode, sepNode, pageNode);
  } else {
    stageTitle.textContent = group + ' / ' + label;
  }
}
function chooseProject(key, updateUrl = true) {
  if (key !== selected) {
    const left = leaveUiEditor();
    if (left === false) {
      $('project-picker').value = selected;
      return;
    }
    if (left && typeof left.then === 'function') {
      $('project-picker').value = selected;
      void left.then(ok => { if (ok) chooseProject(key, updateUrl); });
      return;
    }
  }
  const project = state.projects.find(p => p.key === key);
  const switchedProject = key !== selected;
  if (switchedProject) {
    previewMenuDraft = null;
    runtimeCardTargetOverride = null;
    closePreviewMenu(false);
    if (state.agentBridge && state.agentBridge.projectKey !== key) {
      state.agentBridge = null;
    }
    bridgeSyncingProject = key || '';
  }
  selected = key;
  if (!project?.valid && !['projects','documents','other','svg-editor'].includes(page)) page = 'projects';
  if (updateUrl) setProjectQuery();
  if (updateUrl) void api('/api/console-preferences', {
    method:'PUT',body:{selectedProjectKey:key || null}
  }).catch(() => {});
  publishProjectChange();
  if (key && !project) notify('所选项目未登记，请从本地项目列表选择。');
  render();
  void sendActivity(true, true);
  if (switchedProject && key && !offline && !disposed && !polling) {
    void pollState().catch(() => {});
  }
}
function updateChrome() {
  updatePluginTabs();
  const picker = $('project-picker');
  const signature = JSON.stringify(state.projects.map(p => [p.key,p.name,p.valid])) + selected;
  if (picker.dataset.signature !== signature) {
    const placeholder = node('option', selected && !currentProject() ? '所选项目未登记' : '选择本地项目');
    placeholder.value = '';
    picker.replaceChildren(placeholder);
    state.projects.forEach(p => {
      const option = node('option', p.name + (p.valid ? '' : ' · 不可用'));
      option.value = p.key; option.disabled = !p.valid; picker.append(option);
    });
    picker.dataset.signature = signature;
  }
  picker.value = currentProject() ? selected : '';
  picker.disabled = !loaded || offline;
  $('context').textContent = currentProject() ? text(page === 'git' && git ? git.branch : detail?.git?.branch, '分支未提供') : '本地项目';
  $('context').title = currentProject()?.name || '本地项目';
  renderConnectionBadge();
  const shutdownButton = $('console-shutdown');
  if (shutdownButton) shutdownButton.disabled = !loaded || offline || shutdownPending;
  $('footer-path').textContent = currentProject()?.path || '';
  document.querySelectorAll('nav [data-page]').forEach(b => {
    b.disabled = !loaded || (!['documents','settings','other','svg-editor'].includes(b.dataset.page) && !currentProject()?.valid);
    if (b.dataset.page === page) b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  });
  $('settings-button')?.setAttribute('aria-pressed',String(page === 'settings'));
  const stageBreadcrumbs = {
    overview: ['工作区', '项目概览'],
    build: ['工作区', '构建与测试'],
    git: ['工作区', 'Git 版本管理'],
    'project-assets': ['资料与工具', '项目文件'],
    particles: ['创作台', '粒子'],
    documents: ['资料与工具', '文档 / Skill'],
    canvas: ['创作台', '自由画布'],
    'ui-editor': ['创作台', 'UI 编辑器'],
    'svg-editor': ['创作台', 'SVG 编辑器'],
    other: ['其他', otherTitle()],
    projects: ['工作区', '本地项目'],
    settings: ['系统', '设置'],
  };
  const activePlugin = page.startsWith('plugin:') ? pluginDescriptors().find(item => 'plugin:' + item.id === page) : null;
  if (activePlugin) setStageBreadcrumb('创作台', activePlugin.title);
  else {
    const [crumbGroup, crumbLabel] = stageBreadcrumbs[page] || ['工作区', '制造工作台'];
    setStageBreadcrumb(crumbGroup, crumbLabel);
  }
  if ($('heading-actions')) replace($('heading-actions'),headingActionButtons());
  if (previewMenuOpen) renderPreviewMenu();
  if ($('overview-task')) {
    replace($('overview-task'),overviewTasks());
  }
}
function previewAuthModeOf(status) {
  return status?.auth_mode === 'player' || status?.player_login === true ? 'player' : 'guest';
}
function previewTargetOf(status) {
  return status?.target === 'web' ? 'web' : 'desktop';
}
function safeLocalWebPreviewUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'http:' ||
      !/^maker-[a-f0-9]{24}\.localhost$/i.test(url.hostname) ||
      !url.port ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    )
      return null;
    return url.href;
  } catch (_) {
    return null;
  }
}
function previewModeBadge(status) {
  if (!status || status.process_alive !== true) return '';
  const target = previewTargetOf(status);
  const auth = previewAuthModeOf(status);
  if (target === 'web') return auth === 'player' ? 'Web · 玩家登录 (debug)' : 'Web · 免登录';
  return auth === 'player' ? '桌面 · 玩家登录 (debug)' : '桌面 · 免登录';
}
function taskActionLabel(task) {
  const base = actionLabels[task.action] || task.action;
  if (task.action === 'preview.install') {
    return task.previewTarget === 'web' ? '安装 Web Runtime' : base;
  }
  if (task.action === 'preview.update') {
    return task.previewTarget === 'web' ? '更新 Web Runtime' : base;
  }
  if (task.action === 'preview.start') {
    const isWeb = task.previewTarget === 'web';
    if (isWeb && task.previewAuthMode === 'player') return '启动 Web 预览（玩家登录）';
    if (isWeb) return '启动 Web 预览（免登录）';
    if (task.previewAuthMode === 'player') return '启动预览（玩家登录）';
    if (task.previewAuthMode === 'guest') return '启动预览（免登录）';
  }
  return base;
}
function runtimeActionLabel(action, target = 'desktop') {
  if (action === 'preview.install') return target === 'web' ? '安装 Web Runtime' : '安装桌面 Runtime';
  if (action === 'preview.update') return target === 'web' ? '更新 Web Runtime' : '更新桌面 Runtime';
  return actionLabels[action] || action;
}
function activeRuntimeDisplayTarget(status = preview) {
  if (runtimeCardTargetOverride === 'desktop' || runtimeCardTargetOverride === 'web') {
    return runtimeCardTargetOverride;
  }
  if (status?.process_alive === true) return previewTargetOf(status);
  return rememberedPreviewMode(selected).target;
}
// Temporarily disable player login option in the console preview menu until cloud save alignment is ready.
const PLAYER_PREVIEW_UI_ENABLED = false;
function normalizePreviewModePref(value) {
  return {
    target: value?.target === 'web' ? 'web' : 'desktop',
    authMode: PLAYER_PREVIEW_UI_ENABLED && value?.authMode === 'player' ? 'player' : 'guest',
  };
}
function rememberedPreviewMode(key = selected) {
  const saved = key ? previewModePrefs.get(key) : null;
  return saved ? { ...saved } : { target: 'desktop', authMode: 'guest' };
}
function previewComboLabel(mode) {
  const normalized = normalizePreviewModePref(mode);
  const where = normalized.target === 'web' ? 'Web 浏览器' : '本地桌面';
  const who = normalized.authMode === 'player' ? '玩家登录' : '免登录';
  return where + ' · ' + who;
}
function applyPreviewModePrefs(map) {
  if (!map || typeof map !== 'object') return;
  for (const [key, value] of Object.entries(map)) {
    if (key && value && typeof value === 'object') {
      previewModePrefs.set(key, normalizePreviewModePref(value));
    }
  }
}
function savePreviewModePref(key, mode, persist = true) {
  if (!key) return;
  const normalized = normalizePreviewModePref(mode);
  const prev = previewModePrefs.get(key);
  const changed = !prev || prev.target !== normalized.target || prev.authMode !== normalized.authMode;
  previewModePrefs.set(key, normalized);
  if (persist && changed) {
    void api('/api/console-preferences', {
      method: 'PUT',
      body: { previewMode: { projectKey: key, ...normalized } },
    }).catch(() => {});
  }
}
function defaultPreviewDraft(status) {
  if (status?.process_alive === true) {
    return { target: previewTargetOf(status), authMode: previewAuthModeOf(status) };
  }
  return rememberedPreviewMode(selected);
}
function currentPreviewDraft() {
  if (!previewMenuDraft || previewMenuDraft.projectKey !== selected) {
    previewMenuDraft = { projectKey: selected, ...defaultPreviewDraft(preview) };
  }
  return previewMenuDraft;
}
function setPreviewMenuDraft(patch) {
  const base = currentPreviewDraft();
  const requestedAuth =
    patch.authMode === 'player' || patch.authMode === 'guest' ? patch.authMode : base.authMode;
  previewMenuDraft = {
    projectKey: selected,
    target: patch.target === 'web' || patch.target === 'desktop' ? patch.target : base.target,
    authMode: PLAYER_PREVIEW_UI_ENABLED ? requestedAuth : 'guest',
  };
  if (selected && preview?.process_alive !== true) {
    savePreviewModePref(selected, previewMenuDraft);
    runtimeCardTargetOverride = null;
    if ($('heading-actions')) replace($('heading-actions'), headingActionButtons());
    if (page === 'overview') renderOverview();
    if (page === 'build') updateBuild();
  }
  if (previewMenuOpen) renderPreviewMenu();
  return previewMenuDraft;
}
function evaluatePreviewDraft(status, draft) {
  const target = draft?.target === 'web' ? 'web' : 'desktop';
  const authMode = draft?.authMode === 'player' ? 'player' : 'guest';
  const running = status?.process_alive === true;
  const activeTarget = running ? previewTargetOf(status) : '';
  const activeAuth = running ? previewAuthModeOf(status) : '';
  const isSameAsActive = running && activeTarget === target && activeAuth === authMode;
  const desktopInstallMissing = status?.process_alive === false && status?.install_state === 'missing';
  const webInstallMissing = status?.web_runtime?.install_state === 'missing';
  const desktopUnavailable = status?.supported === false || (status?.process_alive !== false && !running);
  const playerSupport = status?.player_preview;
  const playerSupported = PLAYER_PREVIEW_UI_ENABLED && (playerSupport ? playerSupport.supported === true : true);
  const isMultiplayer = Boolean(
    status?.player_preview?.network_required || status?.web_preview?.network_required
  );
  const serverHint = isMultiplayer ? '（服务器代码改动需先推送并远端构建后才会生效）' : '';
  const playerReason = !PLAYER_PREVIEW_UI_ENABLED
    ? '玩家登录模式暂未开放，请使用免登录模式。'
    : playerSupport?.reason || '仅支持 production 环境下的项目（需有效 p_ 或 m_ 项目 ID）';
  const webGuestSupport = status?.web_preview?.guest;
  const webGuestSupported = webGuestSupport ? webGuestSupport.supported === true : true;
  const webGuestReason = webGuestSupport?.reason || '当前项目暂不支持 Web 免登录预览';
  const webPlayerSupport = status?.web_preview?.player;
  const webPlayerSupported =
    PLAYER_PREVIEW_UI_ENABLED && (webPlayerSupport ? webPlayerSupport.supported === true : playerSupported);
  const webPlayerReason = !PLAYER_PREVIEW_UI_ENABLED
    ? playerReason
    : webPlayerSupport?.reason || playerReason;
  let supported = true;
  let reason = '';
  if (target === 'desktop') {
    if (desktopUnavailable) {
      supported = false;
      reason = text(status?.error, status?.supported === false ? '当前平台不支持桌面本地预览。' : '当前预览状态未就绪，请先检测状态。');
    } else if (authMode === 'player' && !playerSupported) {
      supported = false;
      reason = playerReason;
    }
  } else {
    if (status?.process_alive !== false && !running) {
      supported = false;
      reason = text(status?.error, '当前预览状态未就绪，请先检测状态。');
    } else if (authMode === 'guest' && !webGuestSupported) {
      supported = false;
      reason = webGuestReason;
    } else if (authMode === 'player' && !webPlayerSupported) {
      supported = false;
      reason = webPlayerReason;
    }
  }
  const needsInstall = target === 'desktop'
    ? (desktopInstallMissing && !running)
    : (webInstallMissing && !(running && activeTarget === 'web'));
  const reopenWeb = running && isSameAsActive && target === 'web';
  const action = needsInstall ? 'preview.install' : (reopenWeb ? 'preview.refresh' : 'preview.start');
  let buttonLabel = target === 'web' ? '启动 Web 预览' : '启动预览';
  if (running) {
    if (reopenWeb) buttonLabel = '打开 Web 预览';
    else if (isSameAsActive) buttonLabel = '当前运行中';
    else if (needsInstall && target === 'web') buttonLabel = '安装 Web Runtime';
    else buttonLabel = '切换并重启';
  } else if (needsInstall) {
    buttonLabel = target === 'web' ? '安装并启动 Web 预览' : '安装并启动预览';
  }
  let hint = '';
  if (!supported) hint = reason;
  else if (reopenWeb) hint = '将刷新本地代码并在浏览器新标签打开 Web 预览。';
  else if (isSameAsActive) hint = '当前已在此运行位置与身份下运行。';
  else if (needsInstall && target === 'web') {
    hint = running
      ? '切换到 Web 预览前需先下载共享 Web Runtime（约 46 MB，多项目共用）。'
      : '首次使用 Web 预览将下载共享 Web Runtime（约 46 MB，多项目共用），安装完成后自动启动。';
  } else if (needsInstall) hint = '将先下载安装本地桌面 Runtime，再按所选身份启动预览。';
  else if (target === 'web') {
    hint = authMode === 'player'
      ? (isMultiplayer
          ? '新标签打开，生产账号 + debug 云档 + 线上大厅匹配' + serverHint + '；改客户端代码后需先点刷新再重载页面。'
          : '将在浏览器新标签打开，使用生产账号与 debug 云档；改代码后需先点刷新再重载页面。')
      : (isMultiplayer
          ? '新标签打开，免登录直连线上测试房' + serverHint + '；改客户端代码后需先点刷新再重载页面。'
          : '将在浏览器新标签打开，匿名运行（-skip_login），使用本地共享 Web Runtime。');
  } else {
    hint = authMode === 'player'
      ? (isMultiplayer
          ? '使用生产账号 + debug 云档 + 线上大厅匹配' + serverHint + '；仅保留脱敏 Lua 日志。'
          : '使用生产入口与 debug 云档，扫码或复用既有 Runtime 缓存；仅保留脱敏 Lua 日志。')
      : (isMultiplayer
          ? '默认方式 · 免登录直连线上测试房' + serverHint + '。'
          : '默认方式 · 本地窗口离线快速调试，不连玩家账号。');
  }
  const remembered = rememberedPreviewMode(selected);
  const isDefaultRemembered = remembered.target === 'desktop' && remembered.authMode === 'guest';
  const activeLabel = running
    ? '运行中 · ' + previewModeBadge(status)
    : (isDefaultRemembered ? '默认 · ' : '当前 · ') + previewComboLabel(remembered);
  const activeWebUrl = running && activeTarget === 'web'
    ? safeLocalWebPreviewUrl(status.preview_url) : null;
  return {
    target,
    authMode,
    supported,
    reason,
    running,
    isSameAsActive,
    needsInstall,
    action,
    buttonLabel,
    hint,
    activeLabel,
    activeWebUrl,
    webSupported: webGuestSupported || webPlayerSupported,
    playerSupported: target === 'web' ? webPlayerSupported : playerSupported,
  };
}
function positionPreviewMenu() {
  const menu = $('preview-mode-menu');
  if (!menu || menu.hidden || typeof document === 'undefined' || typeof window === 'undefined') return;
  const anchor = document.querySelector?.('.preview-split') || document.querySelector?.('.preview-split-toggle');
  if (!anchor || typeof anchor.getBoundingClientRect !== 'function') return;
  const rect = anchor.getBoundingClientRect();
  const margin = 12;
  const width = Math.min(308, Math.max(220, window.innerWidth - margin * 2));
  menu.style.width = width + 'px';
  const left = Math.max(margin, Math.min(rect.right - width, window.innerWidth - width - margin));
  const menuHeight = menu.offsetHeight || 280;
  let top = rect.bottom + 8;
  if (top + menuHeight > window.innerHeight - margin && rect.top - margin - 8 > menuHeight) {
    top = Math.max(margin, rect.top - menuHeight - 8);
  } else if (top + menuHeight > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - menuHeight - margin);
  }
  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(top) + 'px';
}
function renderPreviewMenu() {
  const menu = $('preview-mode-menu');
  if (!menu) return;
  if (!previewMenuOpen || !currentProject()?.valid) {
    menu.hidden = true;
    return;
  }
  const draft = currentPreviewDraft();
  const stateInfo = evaluatePreviewDraft(preview, draft);
  const signature = JSON.stringify([
    selected,
    draft.target,
    draft.authMode,
    stateInfo.activeLabel,
    stateInfo.activeWebUrl,
    stateInfo.buttonLabel,
    stateInfo.hint,
    stateInfo.supported,
    stateInfo.isSameAsActive,
    offline,
    busy(),
  ]);
  if (!menu.hidden && menu.dataset?.signature === signature) {
    positionPreviewMenu();
    return;
  }
  if (menu.dataset) menu.dataset.signature = signature;
  const head = node('div',undefined,'preview-mode-head');
  head.append(
    node('span','预览方式','preview-mode-title'),
    node('span',stateInfo.activeLabel,'preview-mode-current' + (stateInfo.running ? ' is-running' : ''))
  );
  const targetField = node('fieldset',undefined,'preview-mode-field');
  targetField.append(node('legend','运行位置','preview-mode-label'));
  const seg = node('div',undefined,'preview-mode-segmented');
  seg.setAttribute('role','radiogroup');
  seg.setAttribute('aria-label','运行位置');
  for (const option of [
    { value: 'desktop', label: '本地桌面' },
    { value: 'web', label: 'Web 浏览器' },
  ]) {
    const label = node('label',undefined,'preview-mode-seg-option' + (draft.target === option.value ? ' is-selected' : ''));
    const input = node('input');
    input.type = 'radio';
    input.name = 'preview-target';
    input.value = option.value;
    input.checked = draft.target === option.value;
    input.addEventListener('change',() => { setPreviewMenuDraft({ target: option.value }); });
    label.append(input, node('span',option.label));
    seg.append(label);
  }
  targetField.append(seg);

  const authField = node('fieldset',undefined,'preview-mode-field');
  authField.append(node('legend','玩家身份','preview-mode-label'));
  const radios = node('div',undefined,'preview-mode-radios');
  radios.setAttribute('role','radiogroup');
  radios.setAttribute('aria-label','玩家身份');
  for (const option of [
    { value: 'guest', title: '免登录', desc: '默认 · 不连玩家账号，离线快速调试', disabled: false },
    {
      value: 'player',
      title: '玩家登录',
      desc: PLAYER_PREVIEW_UI_ENABLED
        ? '生产账号 · debug 云档 · 扫码或复用既有缓存'
        : '暂不可用 · 待后续优化后开放',
      disabled: !PLAYER_PREVIEW_UI_ENABLED,
    },
  ]) {
    const isDisabled = option.disabled === true;
    const label = node(
      'label',
      undefined,
      'preview-mode-radio' +
        (draft.authMode === option.value ? ' is-selected' : '') +
        (isDisabled ? ' is-disabled' : '')
    );
    const input = node('input');
    input.type = 'radio';
    input.name = 'preview-auth';
    input.value = option.value;
    input.checked = draft.authMode === option.value;
    input.disabled = isDisabled;
    if (isDisabled) label.setAttribute('aria-disabled','true');
    input.addEventListener('change',() => {
      if (isDisabled) return;
      setPreviewMenuDraft({ authMode: option.value });
    });
    const copy = node('span',undefined,'preview-mode-item-copy');
    copy.append(node('span',option.title,'preview-mode-item-title'), node('span',option.desc,'preview-mode-item-desc'));
    label.append(input, copy);
    radios.append(label);
  }
  authField.append(radios);

  const hint = node('p',stateInfo.hint,'preview-mode-hint' + (!stateInfo.supported ? ' is-error' : ''));
  const applyBtn = button(stateInfo.buttonLabel,event => {
    event?.stopPropagation?.();
    const chosen = { ...currentPreviewDraft() };
    const isRunningNow = preview?.process_alive === true;
    const isWebReopen = chosen.target === 'web' && stateInfo.action === 'preview.refresh';
    const webWindow = chosen.target === 'web' && (isWebReopen || (!isRunningNow && !stateInfo.needsInstall))
      ? openPendingWebPreviewTab() : null;
    closePreviewMenu(true, true);
    void runProjectAction(stateInfo.action,{
      previewTarget:chosen.target,
      previewAuthMode:chosen.authMode,
      allowModeSwitch:isRunningNow && !stateInfo.needsInstall && !isWebReopen,
      startAfterInstall:stateInfo.needsInstall && !isRunningNow,
      openWebTab:isWebReopen,
      skipConfirm:isWebReopen,
      webWindow,
    });
  },{
    className:'primary preview-mode-apply',
    disabled:offline || busy() || !stateInfo.supported || (stateInfo.isSameAsActive && stateInfo.target !== 'web'),
  });
  applyBtn.dataset.previewApply = 'true';

  const children = [head, targetField, authField, hint, applyBtn];
  if (stateInfo.running) {
    children.push(node('div',undefined,'preview-mode-divider'));
    const footer = node('div',undefined,'preview-mode-footer');
    if (stateInfo.activeWebUrl) {
      const openLink = node('a','打开 Web 预览','preview-mode-footer-item');
      openLink.href = stateInfo.activeWebUrl;
      openLink.target = '_blank';
      openLink.rel = 'noopener noreferrer';
      openLink.referrerPolicy = 'no-referrer';
      openLink.addEventListener('click',() => closePreviewMenu(true, false));
      footer.append(openLink);
    }
    const stopBtn = button('停止预览',event => {
      event?.stopPropagation?.();
      closePreviewMenu(true, true);
      void runProjectAction('preview.stop');
    },{className:'preview-mode-footer-item danger',disabled:offline || busy()});
    footer.append(stopBtn);
    children.push(footer);
  }
  menu.hidden = false;
  menu.replaceChildren(...children);
  positionPreviewMenu();
}
function openPreviewMenu() {
  currentPreviewDraft();
  previewMenuOpen = true;
  if ($('heading-actions')) replace($('heading-actions'),headingActionButtons());
  renderPreviewMenu();
}
function closePreviewMenu(rerender = true, clearDraft = false) {
  if (clearDraft) previewMenuDraft = null;
  if (!previewMenuOpen) return;
  previewMenuOpen = false;
  const menu = $('preview-mode-menu');
  if (menu) menu.hidden = true;
  if (rerender && $('heading-actions')) replace($('heading-actions'),headingActionButtons());
}
function headingActionButtons() {
  const actions = previewActions(preview);
  const previewBusy = actionBusy('preview.start') || actionBusy('preview.refresh') ||
    actionBusy('preview.install') || actionBusy('preview.update') || actionBusy('preview.stop');
  const qrcodeBusy = actionBusy('qrcode');
  const webGuestOk = preview?.web_preview?.guest?.supported === true;
  const webPlayerOk = PLAYER_PREVIEW_UI_ENABLED && preview?.web_preview?.player?.supported === true;
  const remembered = rememberedPreviewMode(selected);
  const runningPreview = preview?.process_alive === true;
  const webRuntimeMissing = preview?.web_runtime?.install_state === 'missing';
  const rememberedWebReady = !runningPreview && remembered.target === 'web' &&
    preview?.process_alive === false &&
    (remembered.authMode === 'player' ? webPlayerOk : webGuestOk);
  const mainAction = runningPreview
    ? actions[0]
    : remembered.target === 'web'
      ? (rememberedWebReady ? (webRuntimeMissing ? 'preview.install' : 'preview.start') : undefined)
      : actions[0];
  const menuAvailable = actions.length > 0 || runningPreview ||
    (preview?.process_alive === false && (webGuestOk || webPlayerOk));
  const activePreviewTask = tasksFor(selected).find(item =>
    item.status === 'running' && item.action.startsWith('preview.')
  );
  const local = button('本地预览',() => {
    closePreviewMenu(false, true);
    if (!mainAction) return;
    if (runningPreview) {
      if (previewTargetOf(preview) === 'web' && mainAction === 'preview.refresh') {
        void runProjectAction('preview.refresh', {
          previewTarget: 'web',
          openWebTab: true,
          skipConfirm: true,
          webWindow: openPendingWebPreviewTab(),
        });
      } else {
        void runProjectAction(mainAction);
      }
    } else {
      const extra = {};
      if (remembered.target !== 'desktop') {
        extra.previewTarget = remembered.target;
        if (mainAction === 'preview.start') extra.webWindow = openPendingWebPreviewTab();
      }
      if (remembered.authMode !== 'guest' || remembered.target !== 'desktop') {
        extra.previewAuthMode = remembered.authMode;
      }
      void runProjectAction(mainAction, extra);
    }
  },{className:'preview-button preview-split-main',icon:'monitor',loading:previewBusy,
    disabled:offline || busy() || !mainAction,focus:'heading-preview'});
  local.title = previewBusy
    ? '本地预览 · ' + (activePreviewTask ? taskActionLabel(activePreviewTask) : '正在处理') + '中…'
    : mainAction
      ? '本地预览 · ' + (runningPreview
          ? (previewTargetOf(preview) === 'web' && mainAction === 'preview.refresh'
              ? '刷新并打开 Web 预览'
              : actionLabels[mainAction] + '（' + previewModeBadge(preview) + '）')
          : (remembered.target === 'web'
              ? (mainAction === 'preview.install' ? '安装并启动 Web 预览' : '启动 Web 预览')
              : actionLabels[mainAction]) + '（' + previewComboLabel(remembered) + '）')
      : '本地预览 · ' + (previewError || text(preview?.error,previewLabel()));
  const toggle = button('',event => {
    event?.stopPropagation?.();
    if (previewMenuOpen) closePreviewMenu(true, false);
    else openPreviewMenu();
  },{className:'preview-button preview-split-toggle',icon:'chevronDown',iconOnly:true,
    disabled:offline || busy() || !menuAvailable,focus:'heading-preview-menu'});
  toggle.setAttribute('aria-label','选择本地预览方式');
  toggle.setAttribute('aria-haspopup','dialog');
  toggle.setAttribute('aria-expanded',String(previewMenuOpen));
  toggle.title = '展开选择运行位置与玩家身份';
  const split = node('div',undefined,'preview-split');
  split.append(local,toggle);
  const checking = pendingActions.get(selected) === 'lua-lsp.check' ||
    tasksFor(selected).some(item => item.action === 'lua-lsp.check' && item.status === 'running');
  const task = tasksFor(selected).find(t => t.action === 'build');
  const presentation = buildPresentation(task,pendingActions.get(selected) === 'build',offline);
  const build = button(checking ? 'Lua 检查中' : presentation.active ? presentation.label : '构建',
    () => void runProjectAction('build'),
    {className:'build-button' + (presentation.active || checking ? ' is-building' : ''),
      icon:presentation.active || checking ? 'refresh' : 'hammer',disabled:offline || busy(),focus:'heading-build'});
  build.setAttribute('aria-busy',String(presentation.active || checking));
  const primary = node('div',undefined,'actions heading-primary');
  primary.append(split,build,button('测试二维码',() => void runProjectAction('qrcode'),{
    icon:'qrcode',loading:qrcodeBusy,disabled:offline || busy(),focus:'heading-qrcode'
  }));
  return [primary];
}
function luaCheckOption() {
  const label = node('label',undefined,'lua-check-option');
  const input = node('input');
  input.type = 'checkbox';
  input.checked = buildChecksLua;
  input.disabled = offline || busy();
  input.dataset.focus = 'build-lua-check';
  input.setAttribute('aria-label','构建前检查 Lua');
  input.addEventListener('change',() => {
    buildChecksLua = input.checked;
    try { localStorage.setItem('maker-console-build-lua-check', buildChecksLua ? 'on' : 'off'); }
    catch (_) { notify('无法保存 Lua 检查设置'); }
  });
  label.append(input, document.createTextNode('构建前检查 Lua'));
  return label;
}

function pluginDescriptors(value = state.plugins) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.filter(plugin => {
    if (!plugin || typeof plugin.id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(plugin.id) ||
        seen.has(plugin.id) || typeof plugin.title !== 'string' || !plugin.title.trim() ||
        plugin.title.length > 80 || plugin.protocolVersion !== 1 || plugin.requiresProject !== true) return false;
    seen.add(plugin.id);
    return true;
  }).slice(0,32).sort((a,b) => (a.order || 0) - (b.order || 0));
}
function pluginUrl(ready, project) {
  const url = new URL(ready.url);
  if (ready.projectPath !== project || url.protocol !== 'http:' || url.hostname !== '127.0.0.1' ||
      !url.port || url.username || url.password || url.pathname !== '/' || url.search || !url.hash)
    throw new Error('插件返回了无效的项目地址。');
  return url.href;
}
function pluginMessageMatches(event, session) {
  return Boolean(session.iframe && event.source === session.iframe.contentWindow &&
    event.origin === session.origin && event.data && event.data.protocolVersion === 1 &&
    ['maker-console:plugin-ready','maker-console:plugin-activity'].includes(event.data.type));
}
function sendPluginTheme(session, type = 'maker-console:theme') {
  if (!session.iframe || !session.origin) return;
  const theme = window.MakerConsole.getTheme();
  session.iframe.contentWindow.postMessage({type,protocolVersion:1,theme},session.origin);
}
function updatePluginTabs() {
  const tabs = $('plugin-tabs');
  const plugins = pluginDescriptors();
  const signature = JSON.stringify(plugins);
  if (tabs.dataset.signature === signature) return;
  tabs.dataset.signature = signature;
  tabs.replaceChildren(...plugins.map(plugin => {
    const tab = button('',() => navigate('plugin:' + plugin.id),{icon:'blocks'});
    tab.append(node('span',plugin.title,'nav-label'));
    tab.title = plugin.title;
    tab.dataset.page = 'plugin:' + plugin.id;
    return tab;
  }));
}
function pluginStatus(session, message, retry = false) {
  session.status.hidden = !message;
  session.status.replaceChildren(node('p',message,'muted'));
  if (retry) session.status.append(button('重新连接',async () => {
    if (offline || disposed || session.loading) return;
    if (session.iframe && !await consoleConfirm({
      title: '重新连接插件？',
      message: '重新连接将清空此插件尚未保存的页面编辑，不会取消已提交的远端任务。确认继续？',
      confirmText: '确认重新连接',
    })) return;
    if (offline || disposed || session.loading) return;
    clearTimeout(session.timer);
    session.iframe?.remove();
    session.iframe = null;
    void startPlugin(session);
  },{icon:'refresh',disabled:offline || disposed || session.loading}));
}
async function startPlugin(session) {
  if (session.loading || offline || disposed) return;
  session.loading = true;
  pluginStatus(session,'正在加载 ' + session.plugin.title + '…');
  try {
    const ready = await api(projectPath(session.key,'/plugins/' + session.plugin.id + '/open'),
      {method:'POST',body:{},timeoutMs:80000});
    if (disposed) return;
    const url = pluginUrl(ready,session.projectPath);
    session.origin = new URL(url).origin;
    const frame = node('iframe',undefined,'plugin-frame');
    frame.title = session.plugin.title + ' · ' + session.projectName;
    frame.referrerPolicy = 'origin';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-downloads allow-modals');
    frame.setAttribute('credentialless','');
    session.iframe = frame;
    frame.addEventListener('load',() => {
      if (session.iframe !== frame) return;
      sendPluginTheme(session,'maker-console:connect');
    });
    session.timer = setTimeout(() => {
      pluginStatus(session,'插件未完成连接。可重新连接；已有页面编辑不会被自动清除。',true);
    },20000);
    frame.src = url;
    session.element.append(frame);
  } catch (error) {
    session.loading = false;
    pluginStatus(session,error.message,true);
  } finally { session.loading = false; }
}
function pruneFailedPluginSessions() {
  for (const [id, session] of pluginSessions) {
    if (session.loading || session.iframe) continue;
    clearTimeout(session.timer);
    session.element.remove();
    pluginSessions.delete(id);
  }
}
function renderPlugin(plugin) {
  const id = selected + ':' + plugin.id;
  let session = pluginSessions.get(id);
  if (!session) {
    if (pluginSessions.size >= 8) pruneFailedPluginSessions();
    if (pluginSessions.size >= 8) {
      $('view').hidden = false;
      $('plugin-views').hidden = true;
      replace($('view'),[heading('已达到插件工作区上限'),
        node('p','最多保留 8 个工作区。请保存已有编辑并重新打开制造工作台。','muted')]);
      return;
    }
    const project = currentProject();
    const element = node('div',undefined,'plugin-workspace');
    const status = node('div',undefined,'plugin-status');
    status.setAttribute('role','status');
    element.append(status);
    session = {plugin,key:selected,projectPath:project.path,projectName:project.name,element,status,iframe:null};
    pluginSessions.set(id,session);
    $('plugin-views').append(element);
    void startPlugin(session);
  }
  session.element.hidden = false;
}

function nestedResult(task) {
  return task?.result?.result && typeof task.result.result === 'object' ? task.result.result : task?.result;
}
function buildFailureTitle(task) {
  const error = text(task?.error,'');
  const result = nestedResult(task);
  if (task?.action === 'lua-lsp.check') {
    const summary = text(result?.summary, '').trim();
    if (summary) return summary;
    return error.split('\n').find(line => line.trim()) || 'Lua 检查未通过。';
  }
  if (/BLACKLISTED|Account restricted|账号受到限制/i.test(error))
    return 'Maker 账号受到限制。请联系管理员核实账号状态，解除限制后再构建。';
  const failure = result?.submitResult?.failure;
  if (failure?.classification === 'auth' || /returned error: (401|403)/i.test(error))
    return '项目同步被拒绝，远端构建未启动。请核对当前 Maker 账号、项目访问权限和登录凭证。';
  if (result?.mode === 'submit_failed_before_build') return '代码提交失败，远端构建未启动。';
  if (result?.mode === 'remote_build_failed' || result?.mode === 'build_failed_after_submit')
    return '远端构建失败。';
  if (result?.mode === 'settings_invalid_before_build' || result?.mode === 'project_invalid_before_build')
    return '项目检查未通过，构建未启动。';
  return error.split('\n').find(line => line.trim()) || '构建失败。';
}
function buildFailureMessage(task) {
  return buildFailureTitle(task);
}
function valueText(value, fallback = '') {
  if (value === undefined || value === null || value === '') return fallback;
  return typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
}
function buildFailureDetails(task) {
  const result = nestedResult(task);
  const lines = [];
  const error = text(task?.error,'');
  if (task?.action === 'lua-lsp.check') {
    const issues = Array.isArray(result?.issues)
      ? result.issues.map(item => valueText(item).trim()).filter(Boolean)
      : [];
    if (issues.length) lines.push(issues.join('\n'));
    if (error && !lines.some(line => line.includes(error))) lines.push(error);
    const output = text(task?.output, '').trim();
    if (output && !lines.some(line => line.includes(output))) lines.push(output);
    return lines.join('\n\n').trim();
  }
  if (error) lines.push(error);
  const submit = result?.submitResult;
  const gitFailure = submit?.failure;
  const buildFailure = result?.buildFailure;
  const extras = [];
  if (result?.mode) extras.push(['失败阶段', result.mode]);
  extras.push(
    ['Git 状态', submit?.status],
    ['Git 分类', gitFailure?.classification],
    ['Git 命令', gitFailure?.command],
    ['Git 退出码', gitFailure?.exitCode],
    ['下一步', gitFailure?.nextAction || buildFailure?.nextAction],
    ['Git 错误', gitFailure?.message],
    ['Git stderr', gitFailure?.stderr],
    ['Git stdout', gitFailure?.stdout],
    ['服务端错误', buildFailure?.message || result?.resultText],
    ['构建错误名', buildFailure?.name]
  );
  extras.forEach(([label, value]) => {
    const textValue = valueText(value);
    if (textValue && !error.includes(textValue)) lines.push(label + '：' + textValue);
  });
  return lines.join('\n').trim();
}
function buildPresentation(task, submitting = false, disconnected = false) {
  if (disconnected) return {label:'连接已断开',stage:'任务结果待核对，请勿重复提交',active:false,tone:'pending'};
  if (submitting) return {label:'正在发起构建',stage:'等待本地服务接收',active:true,tone:'pending'};
  if (!task) return {label:'尚未构建',stage:'',active:false,tone:'muted'};
  if (task.status === 'running') {
    const stages = {sync:'同步项目',prepare:'准备项目',auth:'验证项目访问权限',
      remote_sync:'检查远端版本',commit:'提交本地变更',push:'推送项目',build:'远端构建',
      remote_build:'远端构建',preview:'准备预览'};
    const current = task.progress?.progress;
    const total = task.progress?.total;
    const percent = typeof current === 'number' && Number.isFinite(current) &&
      typeof total === 'number' && Number.isFinite(total) && total > 0 ?
      Math.max(0,Math.min(100,Math.round(current / total * 100))) : undefined;
    return {label:'构建中',stage:stages[task.progress?.phase] || task.progress?.message || '等待构建进度',
      active:true,tone:'pending',percent};
  }
  if (task.status === 'succeeded') return {label:'构建成功',stage:'',active:false,tone:'good'};
  if (task.status === 'failed') return {label:'构建失败',stage:buildFailureTitle(task),active:false,tone:'bad'};
  return {label:'结果待核对',stage:'请先核对远端结果，不要重复提交',active:false,tone:'pending'};
}
function failureBanner(title, detail, tone = 'bad') {
  const banner = node('div',undefined,'failure-banner ' + tone);
  banner.append(node('strong',title));
  if (detail) banner.append(node('pre',detail,'failure-detail'));
  return banner;
}
function buildStatusBlock(task, submitting = false) {
  const info = buildPresentation(task,submitting,offline);
  const block = node('div',undefined,'build-status ' + info.tone);
  const title = node('div',undefined,'build-status-title');
  if (info.active) { const spinner = icon('refresh'); spinner.classList.add('build-spinner'); title.append(spinner); }
  title.append(node('strong',info.label));
  block.append(title);
  if (task?.status === 'failed') {
    block.append(failureBanner(info.stage || '构建失败', buildFailureDetails(task)));
  } else if (info.stage) block.append(node('p',info.stage,'build-stage'));
  if (info.active) {
    const bar = node('div',undefined,'build-progress');
    bar.setAttribute('role','progressbar');
    bar.setAttribute('aria-label','构建进行中');
    bar.setAttribute('aria-valuemin','0');
    bar.setAttribute('aria-valuemax','100');
    const fill = node('span');
    if (info.percent === undefined) bar.classList.add('indeterminate');
    else {
      bar.classList.add('determinate');
      bar.setAttribute('aria-valuenow',String(info.percent));
      fill.style.width = info.percent + '%';
    }
    bar.append(fill);
    block.append(bar);
    if (info.percent !== undefined)
      block.append(node('p','当前阶段 ' + info.percent + '%','build-progress-label muted'));
  }
  return block;
}
function heading(title, subtitle, withActions = false) {
  const wrap = node('div', undefined, 'heading');
  const label = node('div');
  label.append(node('h1', title));
  if (subtitle) label.append(node('p', subtitle, 'path'));
  wrap.append(label);
  if (withActions) {
    const actions = node('div',undefined,'actions'); actions.id = 'heading-actions';
    actions.append(...headingActionButtons()); wrap.append(actions);
  }
  return wrap;
}
function row(label, value) {
  const r = node('div', undefined, 'row');
  const dd = node('dd', value, value === '未提供' || value === '未设置' ? 'is-empty' : undefined);
  r.append(node('dt', label), dd);
  return r;
}
function fields(entries) {
  const list = node('dl');
  entries.forEach(([label,value]) => list.append(row(label, text(value))));
  return list;
}
let selectingProjectFolder = false;
function renderProjects() {
  const view = $('view');
  const title = heading('本地项目', loaded ? state.projects.length + ' 个已登记项目' : '正在读取项目');
  const list = node('section', undefined, 'project-list');
  state.projects.forEach(p => {
    const r = node('div', undefined, 'project-row' + (p.key === selected ? ' is-current' : ''));
    const label = node('div');
    label.append(node('h2', p.name), node('div', p.path, 'path'));
    if (p.key === selected) label.append(node('span','当前项目','tag'));
    if (!p.valid) label.append(node('p', text(p.error,'项目不可用'), 'bad'));
    const actions = node('div', undefined, 'actions');
    actions.append(button('打开', () => {
      chooseProject(p.key);
      if (selected === p.key) navigate('overview');
    }, {disabled:!p.valid}));
    actions.append(button('移除登记（保留项目文件）', () => void removeProject(p.key), {
      icon:'trash',iconOnly:true,className:'icon-button danger',disabled:busy() || busy(p.key),
      focus:'remove-' + p.key
    }));
    r.append(label,actions); list.append(r);
  });
  if (loaded && !state.projects.length) list.append(node('p','尚未登记本地项目','empty'));
  const controls = node('div', undefined, 'actions project-controls');
  const select = button(selectingProjectFolder ? '选择或扫描中…' : '打开本地文件夹', async () => {
    if (selectingProjectFolder) return;
    selectingProjectFolder = true;
    renderProjects();
    try {
      const result = await api('/api/projects/select-folder', {method:'POST',body:{},timeoutMs:140000});
      if (result.cancelled) return;
      await pollState();
      let message = result.added || result.existing
        ? '新增 ' + result.added + ' 个项目，' + result.existing + ' 个已在列表中'
        : '未找到可添加的 Maker 项目';
      if (result.skipped) message += '；' + result.skipped + ' 个目录读取或项目校验失败';
      if (result.limited) message += '；未扫描全部目录，请选择更具体的文件夹继续添加';
      notify(message, result.skipped || result.limited ? 'warning' : undefined);
    } catch (error) { notify(error.message); }
    finally {
      selectingProjectFolder = false;
      if (page === 'projects') renderProjects();
    }
  }, {icon:'folder',disabled:offline || busy() || !loaded || selectingProjectFolder});
  controls.append(select);
  replace(view,[title,list,controls]);
}
async function removeProject(key) {
  if (busy() || busy(key)) return;
  pending.add(key); updateChrome();
  const name = state.projects.find(p => p.key === key)?.name || key;
  try {
    await api(projectPath(key),{method:'DELETE',body:{}});
    state.projects = state.projects.filter(p => p.key !== key);
    pending.delete(key);
    if (selected === key) chooseProject('');
    else render();
    announce('已移除登记：' + name + '。项目文件保留。');
  } catch (error) { notify(error.message); }
  finally { pending.delete(key); updateChrome(); if (page === 'projects') renderProjects(); }
}
function overviewTasks() {
  const tasks = tasksFor(selected);
  const title = node('div',undefined,'section-heading');
  title.append(node('h2','最近任务'),node('span','保留最近 10 次','muted'));
  return [title,...(tasks.length ? tasks.map(task => taskBlock(task)) : [node('p','暂无制造工作台任务','muted')])];
}
${contextCheckScript}
function renderOverview() {
  const p = currentProject();
  const title = heading(p.name,p.path,true);
  title.classList.add('overview-hero');
  if (!detail) { replace($('view'),[title,node('p','正在读取项目配置','empty')]); return; }
  const config = detail.config || {};
  const orientation = config.orientation === 'portrait' || config.orientation === 1 || config.orientation === '1' ? '竖屏' :
    config.orientation === 'landscape' || config.orientation === 2 || config.orientation === '2' ? '横屏' : text(config.orientation, '未设置');
  const pulse = node('div',undefined,'hero-pulse');
  if (detail.git?.branch) pulse.append(node('span',detail.git.branch,'pulse-chip pulse-branch'));
  if (detail.git?.head) pulse.append(node('span',detail.git.head.slice(0,8),'pulse-chip pulse-mono'));
  if (typeof detail.git?.changeCount === 'number') {
    pulse.append(node('span',detail.git.changeCount ? detail.git.changeCount + ' 项变更' : '工作区干净','pulse-chip' + (detail.git.changeCount ? ' pulse-dirty' : '')));
  }
  if (pulse.childNodes.length && title.firstChild) title.firstChild.append(pulse);
  const metrics = node('div',undefined,'metrics env-strip');
  const previewMetric = node('div',undefined,'metric env-slot');
  const previewTone = previewPresentation(preview,previewError).tone;
  previewMetric.append(node('div','本地预览','muted'),node('div',previewLabel(),'value status-dot ' + previewTone));
  metrics.append(previewMetric);
  const runtimeTab = activeRuntimeDisplayTarget(preview);
  const desktopRuntime = runtimePresentation(preview,previewError,'desktop');
  const webRuntime = runtimePresentation(preview,previewError,'web');
  const runtime = runtimeTab === 'web' ? webRuntime : desktopRuntime;
  const runtimeMetric = node('div',undefined,'metric env-slot runtime-metric');
  const runtimeHead = node('div',undefined,'runtime-metric-head');
  runtimeHead.append(node('div','本地 Runtime','muted'));
  const runtimeTabs = node('div',undefined,'runtime-target-tabs');
  runtimeTabs.setAttribute('role','tablist');
  runtimeTabs.setAttribute('aria-label','切换查看桌面或 Web Runtime');
  for (const tabOption of [
    { value: 'desktop', label: '桌面', attention: Boolean(desktopRuntime.update || desktopRuntime.action === 'preview.install') },
    { value: 'web', label: 'Web', attention: Boolean(webRuntime.update || webRuntime.action === 'preview.install') },
  ]) {
    const isActive = runtimeTab === tabOption.value;
    const tabBtn = button(tabOption.label,() => {
      runtimeCardTargetOverride = tabOption.value;
      if (page === 'overview') renderOverview();
    },{className:'runtime-target-tab' + (isActive ? ' is-active' : '')});
    tabBtn.setAttribute('role','tab');
    tabBtn.setAttribute('aria-selected',String(isActive));
    if (!isActive && tabOption.attention) {
      tabBtn.append(node('span',undefined,'runtime-tab-dot'));
      tabBtn.title = tabOption.label + ' Runtime 有待安装或可用更新';
    }
    runtimeTabs.append(tabBtn);
  }
  runtimeHead.append(runtimeTabs);
  runtimeMetric.append(runtimeHead,node('div',runtime.label,'value status-dot ' + runtime.tone));
  if (runtime.detail) runtimeMetric.append(node('div',runtime.detail,'runtime-detail muted'));
  if (runtime.update) runtimeMetric.append(node('div',runtime.update,'runtime-detail pending'));
  if (runtime.action) {
    const targetForAction = runtimeTab;
    runtimeMetric.append(button(runtimeActionLabel(runtime.action, targetForAction),() => void runProjectAction(runtime.action,{
      previewTarget: targetForAction,
      startAfterInstall: false,
    }),{
      disabled:offline || busy(),focus:'overview-runtime-action'
    }));
  }
  metrics.append(runtimeMetric);
  const lua = luaLspPresentation(state.luaLsp);
  const luaMetric = node('div',undefined,'metric env-slot runtime-metric');
  luaMetric.append(node('div','Lua LSP','muted'),node('div',lua.label,'value status-dot ' + lua.tone));
  if (lua.detail) luaMetric.append(node('div',lua.detail,'runtime-detail muted'));
  metrics.append(luaMetric);

  const health = node('section',undefined,'workbench-section overview-health');
  const healthHead = node('div',undefined,'section-heading');
  const healthStatus = detail.health;
  const healthTone = healthStatus?.status === 'ready' ? 'good' : healthStatus?.status === 'error' || healthStatus?.status === 'misplaced_config' ? 'bad' : 'muted';
  healthHead.append(node('h2','项目检查'));
  if (typeof healthStatus?.canBuild === 'boolean') {
    healthHead.append(node('span',healthStatus.canBuild ? '构建条件满足' : '存在构建阻塞','status-pill ' + (healthStatus.canBuild ? 'good' : 'bad')));
  }
  health.append(healthHead);
  health.append(node('p',healthLabel(healthStatus),'health-summary ' + healthTone));
  if (Array.isArray(healthStatus?.issues)) {
    healthStatus.issues.forEach(issue => {
      const item = node('div',undefined,'health-issue');
      item.append(node('p',text(issue.message),'error' === issue.severity ? 'bad' : 'pending'));
      if (issue.path) item.append(node('div',issue.path,'path'));
      if (issue.expectedPath) item.append(node('div','应位于：' + issue.expectedPath,'path'));
      health.append(item);
    });
  }
  if (healthStatus !== undefined) {
    const raw = node('details'); raw.dataset.key = 'health-raw';
    raw.append(node('summary','完整检查结果'),node('pre',text(healthStatus))); health.append(raw);
  }
  if (previewError) health.append(node('p',previewError,'bad'));
  const latestBuild = tasksFor(selected).find(t => t.action === 'build');
  if (latestBuild?.status === 'failed') {
    health.append(failureBanner('最近构建失败', buildFailureDetails(latestBuild) || buildFailureTitle(latestBuild)));
  }

  const contextSection = contextCheckSection();
  contextSection.classList.add('workbench-section');
  const recent = node('section',undefined,'task-history workbench-section'); recent.id = 'overview-task';
  recent.append(...overviewTasks());

  const workbench = node('div',undefined,'overview-workbench');
  workbench.append(health,contextSection,recent);
  const mainCol = node('div',undefined,'overview-main');
  mainCol.append(metrics,workbench);

  const aside = node('aside',undefined,'overview-aside');
  const configSection = node('section',undefined,'spec-group');
  configSection.append(node('h2','项目规格'),fields([
    ['项目版本',config.version],['屏幕方向',orientation],
    ['入口脚本',config.entry],['引擎通道',config.engineTag],
    ['多人模式',typeof config.multiplayer === 'boolean' ? (config.multiplayer ? '开启' : '关闭') : config.multiplayer],
    ['应用 ID',config.appId]
  ]));
  const gitSection = node('section',undefined,'spec-group');
  gitSection.append(node('h2','仓库状态'),fields([
    ['Git 分支',detail.git?.branch],['Git HEAD',detail.git?.head?.slice(0,10)],
    ['工作区变更',detail.git?.changeCount]
  ]));
  aside.append(configSection,gitSection);

  const body = node('div',undefined,'overview-body');
  body.append(mainCol,aside);
  replace($('view'),[title,body]);
  ensureInitialContextCheck();
}
function shutdownBlocked() {
  const editor = uiEditorState();
  if (editor?.isDirty?.() || editor?.isBusy?.()) {
    notify('请先保存 UI 编辑器的修改，并等待当前操作完成。','warning');
    return true;
  }
  if (Array.from(canvasFrames.values()).some(frame => canvasUnsaved(frame) || canvasPending(frame))) {
    notify('请先保存画布修改，并等待素材导入完成。','warning');
    return true;
  }
  if (pending.size || state.tasks.some(task => task.status === 'running')) {
    notify('仍有任务正在执行，请等待完成后再关闭制造工作台。','warning');
    return true;
  }
  return false;
}
async function shutdownConsole() {
  if (shutdownPending || offline || disposed) return;
  if (shutdownBlocked()) return;
  shutdownPending = true;
  const shutdownButton = $('console-shutdown');
  shutdownButton.disabled = true;
  try {
    if (!await confirmAction('console.shutdown') || shutdownBlocked()) return;
    await api('/api/shutdown',{method:'POST',body:{}});
    consoleClosing = true;
    dispose();
    updateChrome();
    for (const id of ['other-view','plugin-views','canvas-views','ui-editor-view','svg-editor-view']) $(id).hidden = true;
    const view = $('view');
    view.hidden = false;
    view.dataset.view = '';
    view.replaceChildren(
      node('h1','制造工作台正在关闭'),
      node('p','可以关闭此页面。再次使用时，请通过 Maker 重新打开制造工作台。','muted')
    );
  } catch (error) {
    notify(error.message === 'Wait for active tasks before stopping the console.'
      ? '仍有任务、更新或文件夹选择正在进行，请完成后再关闭制造工作台。'
      : error.message);
  } finally {
    shutdownPending = false;
    shutdownButton.disabled = !loaded || offline;
    renderConnectionBadge();
  }
}
function luaLspPresentation(status) {
  if (status?.status === 'checking') return {label:'检测中',status:'检测中',detail:'正在检查本机 Lua 诊断环境',tone:'muted'};
  if (!status) return {label:'待检测',status:'未提供',detail:'打开制造工作台后读取本机安装状态',tone:'muted'};
  if (status.ready) return {
    label: '已安装',
    status: '已安装',
    detail: status.version ? text(status.version) : '版本未提供',
    nextAction: text(status.nextAction,'本地 Lua 诊断可用。'),
    tone: 'good'
  };
  const labels = {missing:'未安装',python_missing:'需要 Python',setup_failed:'安装失败'};
  return {
    label: labels[status.status] || '不可用',
    status: labels[status.status] || text(status.status,'不可用'),
    detail: text(status.error, status.status === 'python_missing' ? '需要先准备 Python' : '未检测到 maker-lua-lsp'),
    nextAction: text(status.nextAction,'请运行 taptap-maker lua-lsp setup。'),
    tone: status.status === 'setup_failed' ? 'bad' : 'pending'
  };
}
function luaCheckSummary(task, checking = false) {
  const result = nestedResult(task);
  if (task?.status === 'running' || checking) return '正在检查当前项目 Lua 脚本';
  if (task?.status === 'succeeded') return text(result?.summary,'Lua 检查通过');
  return text(result?.summary || result?.error || task?.error,'Lua 检查未通过');
}
function healthLabel(health) {
  const labels = {ready:'检查通过',warning:'有待处理的问题',error:'检查未通过',
    not_initialized:'项目尚未初始化完整',misplaced_config:'配置文件位置不正确'};
  return labels[health?.status] || '未提供检查结果';
}
function safePreviewUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return ['http:','https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch (_) { return null; }
}
function qrcodeImageSource(task) {
  if (task?.action !== 'qrcode' || task.status !== 'succeeded' || task.result?.ok === false) return null;
  const content = task.result?.result?.content;
  for (const item of Array.isArray(content) ? content : []) {
    if (item.type === 'image' && ['image/png','image/jpeg','image/webp'].includes(item.mimeType) &&
        typeof item.data === 'string' && item.data.length < 2 * 1024 * 1024 && /^[A-Za-z0-9+/=\r\n]+$/.test(item.data))
      return 'data:' + item.mimeType + ';base64,' + item.data;
    if (item.type !== 'text' || typeof item.text !== 'string') continue;
    // The QR tool returns a Markdown image, not an MCP image content block.
    for (const match of item.text.matchAll(/!\[[^\]]*\]\(\s*(https:\/\/[^\s<>"')]+)(?:\s+"[^"]*")?\s*\)/g)) {
      const safe = safePreviewUrl(match[1]);
      if (!safe) continue;
      const url = new URL(safe);
      if (url.origin === 'https://tapcode-sce.spark.xd.com' && /^\/qrcode\/[^/]+\.(?:png|jpe?g|webp)$/i.test(url.pathname))
        return url.href;
    }
  }
  return null;
}
${consoleDialogScript}
function explainQrcode(title, message) {
  void consoleAlert(title, message, '知道了');
}
function showQrcode(task) {
  const source = qrcodeImageSource(task);
  const dialog = $('qrcode-result');
  if (!source || task.projectKey !== selected || (consoleDialogOpen() && !dialog?.open)) return;
  const image = $('qrcode-result-image'), status = $('qrcode-result-status');
  const retry = $('qrcode-result-reload'), original = $('qrcode-result-original');
  $('qrcode-result-project').textContent = '项目：' + task.projectName;
  original.hidden = source.startsWith('data:');
  if (!original.hidden) original.href = source;
  else original.removeAttribute('href');
  const loadImage = () => {
    status.hidden = false; status.textContent = '正在加载二维码…'; status.className = 'muted';
    retry.hidden = true; image.hidden = true;
    image.onload = () => { image.hidden = false; status.hidden = true; };
    image.onerror = () => {
      status.hidden = false; status.textContent = '二维码图片加载失败，可重载图片或打开原图。';
      status.className = 'pending'; retry.hidden = false;
    };
    image.src = source;
  };
  retry.onclick = loadImage;
  if (dialog.removeAttribute) dialog.removeAttribute('aria-busy');
  loadImage();
  if (!dialog.open) dialog.showModal();
}
function showQrcodeLoading(project) {
  const dialog = $('qrcode-result');
  if (!dialog || consoleDialogOpen()) return;
  $('qrcode-result-project').textContent = '项目：' + text(project?.name, '当前项目');
  $('qrcode-result-status').hidden = false;
  $('qrcode-result-status').textContent = '正在生成测试二维码，请稍候…';
  $('qrcode-result-status').className = 'pending';
  $('qrcode-result-image').hidden = true;
  $('qrcode-result-reload').hidden = true;
  $('qrcode-result-original').hidden = true;
  dialog.setAttribute('aria-busy','true');
  dialog.showModal();
}
const handledQrcodeTasks = new Set();
function handleQrcodeCompletion(task) {
  if (task.action !== 'qrcode' || task.status === 'running' || task.projectKey !== selected ||
      handledQrcodeTasks.has(task.id)) return;
  handledQrcodeTasks.add(task.id);
  while (handledQrcodeTasks.size > 100) handledQrcodeTasks.delete(handledQrcodeTasks.values().next().value);
  if (consoleDialogOpen() && !$('qrcode-result')?.open) return;
  if (task.status === 'succeeded') {
    if (qrcodeImageSource(task)) showQrcode(task);
    else {
      if ($('qrcode-result')?.open) {
        if ($('qrcode-result').removeAttribute) $('qrcode-result').removeAttribute('aria-busy');
        $('qrcode-result-status').hidden = false;
        $('qrcode-result-status').textContent = '二维码任务已完成，但未返回可显示的二维码图片，请查看任务结果。';
        $('qrcode-result-status').className = 'pending';
      }
      notify('二维码工具已返回，请在任务结果中查看链接。','warning');
    }
  } else if ($('qrcode-result')?.open) {
    $('qrcode-result').close();
    if ($('qrcode-result').removeAttribute) $('qrcode-result').removeAttribute('aria-busy');
  } else if (task.interaction?.kind === 'select_developer' && !busy(task.projectKey)) {
    void runAction('qrcode',{sourceTaskId:task.id});
  }
}
function taskPreviewUrl(task) {
  if (task.status !== 'succeeded' || task.result?.ok === false) return null;
  const result = task.result?.result || task.result;
  // previewRefresh.url is a POST API endpoint, not a user-facing preview.
  for (const candidate of [result?.previewUrl,result?.preview_url,result?.makerUrl]) {
    const url = safePreviewUrl(candidate);
    if (url) return url;
  }
  return null;
}
function previewActions(status) {
  if (!status || status.supported === false) return [];
  if (status.process_alive === true) return ['preview.refresh','preview.stop'];
  if (status.process_alive !== false) return [];
  if (status.install_state === 'missing') return ['preview.install'];
  if (status.install_state === 'ready') return status.runtime_update_version ?
    ['preview.start','preview.update'] : ['preview.start'];
  return [];
}
function previewStateLabel(value) {
  const labels = {starting:'启动中',running:'运行中',reloading:'刷新中',stopped:'已停止',failed:'启动失败'};
  return labels[value] || '';
}
function previewPresentation(status, requestError = '') {
  if (requestError) return {label:'检测失败',stateLabel:'待检测',tone:'bad',error:requestError,errors:[],errorCount:0};
  if (!status) return {label:'待检测',stateLabel:'待检测',tone:'muted',error:'',errors:[],errorCount:0};
  const errors = Array.isArray(status.errors) ? status.errors
    .filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()) : [];
  const stateLabel = previewStateLabel(status.state) || (status.process_alive === true ? '运行中' :
    status.process_alive === false ? '已停止' : '进程身份未知');
  const error = text(status.error,'');
  const label = status.process_alive === true && errors.length ? stateLabel + ' · 有日志错误' : stateLabel;
  const tone = error || status.state === 'failed' ? 'bad' :
    status.state === 'starting' || status.state === 'reloading' ? 'pending' :
    status.process_alive === true ? 'good' : 'muted';
  return {label,stateLabel,tone,error,errors,errorCount:errors.length};
}
function previewLabel() {
  return previewPresentation(preview,previewError).label;
}
function runtimePresentation(status, error = '', target = 'desktop') {
  if (error) return {label:'检测失败',detail:error,tone:'bad'};
  if (!status) return {label:'待检测',detail:'',tone:'muted'};
  if (target === 'web') {
    const webRuntime = status.web_runtime;
    if (!webRuntime) return {label:'待检测',detail:'',tone:'muted'};
    if (webRuntime.install_state === 'missing') {
      return {label:'未安装',detail:'约 46 MB · 多项目共享',tone:'pending',action:'preview.install'};
    }
    if (webRuntime.install_state === 'ready') {
      const version = webRuntime.version;
      const detail = version ? text(version) : (webRuntime.installed_at ? date(webRuntime.installed_at) : '已就绪');
      const presentation = {label:'已安装',detail,tone:'good'};
      if (status.web_runtime_update_version) {
        presentation.update = '可更新至 ' + text(status.web_runtime_update_version);
        const webRunning = status.process_alive === true && previewTargetOf(status) === 'web';
        if (!webRunning && status.process_alive !== null) presentation.action = 'preview.update';
        else if (webRunning) presentation.update += '，停止 Web 预览后可更新';
      }
      return presentation;
    }
    return {label:'待检测',detail:'',tone:'muted'};
  }
  if (status.install_state === 'missing')
    return {label:'未安装',detail:'',tone:'pending',action:'preview.install'};
  if (status.install_state === 'ready') {
    const version = status.runtime?.runtime_version || status.runtime_version;
    const detail = version && version !== 'unknown' ? text(version) :
      status.installed_at ? date(status.installed_at) : '版本信息未提供';
    const presentation = {label:'已安装',detail,tone:'good'};
    if (status.runtime_update_version) {
      presentation.update = '可更新至 ' + text(status.runtime_update_version);
      if (previewActions(status).includes('preview.update')) presentation.action = 'preview.update';
      else if (status.process_alive === true) presentation.update += '，停止预览后可更新';
    }
    return presentation;
  }
  return {label:'待检测',detail:'',tone:'muted'};
}
function taskStartsOpen(task, open = false, latest = true) {
  return Boolean(open || task?.status === 'running' || (latest &&
    (task?.status === 'unknown' || (task?.status === 'failed' && task?.action !== 'lua-lsp.check'))));
}
function taskOutputText(task) {
  const output = text(task?.output,'').trim();
  if (!output || task?.action !== 'lua-lsp.check') return output;
  const result = nestedResult(task);
  const structured = [task.error,result?.error,result?.summary,
    ...(Array.isArray(result?.issues) ? result.issues : [])]
    .filter(value => typeof value === 'string')
    .flatMap(value => value.split('\n').map(line => line.trim()).filter(Boolean));
  const known = new Set(structured);
  const outputLines = output.split('\n').map(line => line.trim()).filter(Boolean);
  return outputLines.length && outputLines.every(line => known.has(line)) ? '' : output;
}
function taskBlock(task, open = false) {
  const failed = task.status === 'failed';
  const item = node('article',undefined,'task-item');
  const shortcuts = node('div',undefined,'actions task-shortcuts');
  const d = node('details',undefined,'task' + (failed ? ' is-failed' : '')); d.dataset.key = task.id;
  d.open = taskStartsOpen(task,open,tasksFor(task.projectKey)[0]?.id === task.id);
  const summary = node('summary');
  summary.dataset.focus = 'task-' + task.id;
  summary.append(node('strong', taskActionLabel(task)),
    node('span', task.interaction?.kind === 'select_developer' ? '待选择开发者' : statusLabels[task.status] || '结果未知',
      failed ? 'bad' : task.status === 'succeeded' ? 'good' : 'pending'),
    node('time',date(task.startedAt)));
  const meta = node('p','项目：' + text(task.projectName) + ' · 任务：' + text(task.id),'task-meta muted');
  d.append(summary,meta);
  if (task.report) {
    const labels = {running:'正在提交问题反馈…',created:'问题反馈已提交',unavailable:'反馈未能自动提交，请检查 GitHub CLI 登录状态及网络。',unknown:'反馈提交结果未知，请勿重复提交。'};
    shortcuts.append(node('span',labels[task.report.status] || '反馈状态未知','muted'));
    if (task.report.status === 'running') shortcuts.append(node('span',undefined,'loading-spinner'));
    if (task.report.status === 'created' && /^https:\/\/github\.com\/taptap\/(?:maker-mcp|instant-games-open-mcp)\/issues\/\d+$/.test(task.report.issue_url || '')) {
      const link = node('a','查看反馈','preview-link');
      link.href = task.report.issue_url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      shortcuts.append(link);
    }
  }
  if (task.interaction?.kind === 'select_developer' && task.projectKey === selected &&
      tasksFor(task.projectKey).find(item => item.action === 'qrcode')?.id === task.id) {
    shortcuts.append(button('选择开发者并继续',() => void runAction('qrcode',{sourceTaskId:task.id}),{
      disabled:offline || busy(task.projectKey)
    }));
  }
  if (task.finishedAt) d.append(node('p','结束：' + date(task.finishedAt),'task-meta muted'));
  if (task.action === 'qrcode' && task.recovery?.kind === 'developer_unavailable')
    d.append(node('p',task.recovery.message,'pending'));
  if (task.action === 'qrcode' && task.status === 'unknown' && !task.interaction)
    d.append(node('p','远端可能已完成上传。请先核实结果；再次生成可能上传新版本。','pending'));
  if (failed || isLuaCheckFailure(task)) {
    if (task.action === 'build' || isLuaCheckFailure(task)) {
      d.append(failureBanner(buildFailureTitle(task), buildFailureDetails(task)));
      const copyRow = node('div', undefined, 'build-error-inline-actions');
      d.append(copyRow);
      appendBuildErrorAiControls(copyRow, task, { dialogMode: false, statusHost: d });
    }
    else if (task.action !== 'lua-lsp.check') d.append(failureBanner(text(task.error,'操作失败'), ''));
  }
  const previewUrl = taskPreviewUrl(task);
  if (previewUrl) {
    const link = node('a','打开 Web 预览','preview-link');
    link.href = previewUrl; link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.referrerPolicy = 'no-referrer';
    shortcuts.append(link);
  }
  if (task.action === 'qrcode' && task.status === 'succeeded') {
    const source = qrcodeImageSource(task);
    if (source) shortcuts.append(button('查看二维码',() => showQrcode(task),{icon:'qrcode',disabled:task.projectKey !== selected}));
    const content = task.result?.result?.content;
    for (const item of Array.isArray(content) ? content : []) {
      if (item.type === 'image' && ['image/png','image/jpeg','image/webp'].includes(item.mimeType) &&
          typeof item.data === 'string' && /^[A-Za-z0-9+/=\r\n]+$/.test(item.data)) {
        const image = node('img',undefined,'qrcode-image');
        image.src = 'data:' + item.mimeType + ';base64,' + item.data;
        image.alt = '手机测试二维码'; d.append(image);
      } else if (item.type === 'text' && typeof item.text === 'string') {
        d.append(node('pre',item.text,'qrcode-text'));
        const urls = [...new Set(item.text.match(/https?:\/\/[^\s<>"')\]]+/g) || [])].slice(0,8);
        for (const value of urls) {
          const url = safePreviewUrl(value);
          if (!url) continue;
          const link = node('a','打开二维码结果链接','preview-link');
          link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.referrerPolicy = 'no-referrer';
          d.append(link);
        }
      }
    }
  }
  const output = taskOutputText(task);
  if (output || task.status === 'running')
    d.append(node('pre', output || '等待任务输出'));
  if (task.result !== undefined) {
    const result = node('details'); result.dataset.key = 'result-' + task.id;
    result.append(node('summary','完整结果'),node('pre',text(task.result))); d.append(result);
  }
  item.append(d,shortcuts);
  return item;
}
function windowDimensions(settings, info) {
  const orientation = settings.orientation === 'project' ? info.projectOrientation || 'landscape' : settings.orientation;
  const size = settings.preset === 'custom' ? settings.custom : info.presets[settings.preset];
  return orientation === 'portrait' ? {width:size.shortEdge,height:size.longEdge} : {width:size.longEdge,height:size.shortEdge};
}
function renderWindowSettings() {
  const info = preview?.window_settings;
  if (!info) return node('span');
  const key = selected;
  let draft = windowDrafts.get(key);
  if (!draft || (!draft.dirty && !draft.saving)) {
    draft = {settings:JSON.parse(JSON.stringify(info.settings)),dirty:false,saving:false};
    windowDrafts.set(key,draft);
  }
  const disclosure = node('details',undefined,'preview-window-disclosure');
  disclosure.dataset.key = 'preview-window-' + key;
  const summary = node('summary',undefined,'preview-window-summary');
  const effective = preview?.process_alive === true && preview?.preflight?.window || info.effective;
  summary.append(node('span',(effective.height > effective.width ? '竖屏' : '横屏') + ' · ' +
    effective.width + ' × ' + effective.height,'muted'),node('span','窗口设置'));
  if (draft.dirty) summary.append(node('span','未保存','pending'));
  else if (effective.width !== info.effective.width || effective.height !== info.effective.height)
    summary.append(node('span','已保存，刷新后生效','pending'));
  const form = node('form',undefined,'preview-window-settings');
  const disabled = offline || busy(key) || draft.saving;
  const selectField = (label, name, options, value, change) => {
    const wrap = node('label',label);
    const select = node('select'); select.setAttribute('aria-label',label);
    select.dataset.focus = 'preview-window-' + name;
    options.forEach(([value,label]) => { const option = node('option',label); option.value = value; select.append(option); });
    select.value = value; select.disabled = disabled;
    select.addEventListener('change',() => { change(select.value); draft.dirty = true; updateBuild(); });
    wrap.append(select); form.append(wrap);
  };
  selectField('方向','orientation',[
    ['project','跟随项目（' + (info.projectOrientation === 'portrait' ? '竖屏' : info.projectOrientation === 'landscape' ? '横屏' : '未配置，默认横屏') + '）'],
    ['landscape','横屏'],['portrait','竖屏']
  ],draft.settings.orientation,value => { draft.settings.orientation = value; });
  const presetNames = {'16:9':'标准','21:9':'超宽屏','4:3':'平板'};
  selectField('比例','preset',[
    ...Object.keys(info.presets).map(preset => {
      const size = windowDimensions({...draft.settings,preset},info);
      return [preset,preset + ' · ' + presetNames[preset] + ' · ' + size.width + ' × ' + size.height];
    }),['custom','自定义']
  ],draft.settings.preset,value => { draft.settings.preset = value; });
  const size = windowDimensions(draft.settings,info);
  const inputs = {};
  if (draft.settings.preset === 'custom') {
    ['width','height'].forEach(name => {
      const label = name === 'width' ? '宽度' : '高度';
      const wrap = node('label',label);
      const input = node('input'); input.type = 'number'; input.min = '100'; input.max = '4096'; input.step = '1';
      input.required = true; input.value = String(size[name]); input.disabled = disabled;
      input.setAttribute('aria-label',label); input.dataset.focus = 'preview-window-' + name;
      inputs[name] = input; wrap.append(input); form.append(wrap);
      input.addEventListener('input',() => {
        const width = Number(inputs.width.value), height = Number(inputs.height.value);
        draft.settings.custom = {longEdge:Math.max(width,height),shortEdge:Math.min(width,height)};
        draft.dirty = true; save.disabled = disabled;
      });
    });
  }
  const footer = node('div',undefined,'preview-window-footer');
  const active = preview?.process_alive === true ? preview?.preflight?.window : null;
  footer.append(node('span',active ? '运行中：' + active.width + ' × ' + active.height :
    size.width + ' × ' + size.height,'muted'));
  const save = button(draft.saving ? '保存中' : '保存设置',() => {},{disabled:disabled || !draft.dirty});
  save.type = 'submit'; footer.append(save); form.append(footer);
  if (draft.dirty) form.append(node('p','未保存','pending'));
  else if (active && (active.width !== info.effective.width || active.height !== info.effective.height))
    form.append(node('p','已保存，刷新预览后生效（当前游戏状态将重置）','pending'));
  form.addEventListener('submit',async event => {
    event.preventDefault();
    if (disabled || !draft.dirty || draft.saving) return;
    const epoch = selectionEpoch;
    draft.saving = true; updateBuild();
    try {
      const saved = await api(projectPath(key,'/preview/window'),{method:'POST',body:draft.settings});
      draft.settings = saved.settings; draft.dirty = false;
      if (selectionMatches(key,epoch)) {
        if (preview) preview.window_settings = saved;
        announce('预览尺寸已保存：' + saved.effective.width + ' × ' + saved.effective.height);
      }
    } catch (error) { if (selectionMatches(key,epoch)) notify(error.message); }
    finally { draft.saving = false; if (selectionMatches(key,epoch)) updateBuild(); }
  });
  disclosure.append(summary,form);
  return disclosure;
}
function previewCachePanel() {
  const key = selected, epoch = selectionEpoch;
  const panel = node('section',undefined,'preview-cache-panel');
  panel.append(node('h3','本机预览缓存'));
  const label = node('p','尚未统计 · 验证自动保留最近 3 次，运行中或状态不明的记录额外保留。','muted');
  const details = node('p',undefined,'muted');
  details.style.overflowWrap = 'anywhere';
  const projects = node('details');
  projects.append(node('summary','按项目查看占用和缓存位置'));
  const projectList = node('div');
  projectList.style.overflowWrap = 'anywhere';
  projects.append(projectList);
  const actions = node('div',undefined,'actions');
  const format = bytes => (bytes / 1024 ** 3).toFixed(2) + ' GiB';
  const query = async (clear,all = false) => {
    if (clear && !await consoleConfirm({
      title: all ? '清理全部项目预览缓存？' : '清理当前项目预览缓存？',
      message: '清理' + (all ? '全部可确认归属项目' : '当前项目') + '已结束的测试记录、截图、日志及新旧预览副本？运行中、状态不明或归属不明的内容会保留。Runtime 下载资源、安装文件和存档不在此次清理范围。',
      confirmText: '确认清理',
      tone: 'danger',
    })) return;
    refresh.disabled = clean.disabled = cleanAll.disabled = true;
    label.textContent = clear ? '正在清理缓存…' : '正在统计缓存…';
    try {
      const result = await api(projectPath(key,clear ? '/preview/cache/clear' : '/preview/cache'),clear ? {method:'POST',body:{all_projects:all},timeoutMs:300000} : {timeoutMs:300000});
      if (!selectionMatches(key,epoch)) return;
      label.textContent = (result.complete === false ? '已统计占用（不完整）：' : '全部项目预览占用：') + format(result.total_bytes) + ' · 当前项目：' + format(result.bytes);
      const names = {validation:'测试记录及旧副本',sessions:'会话记录及旧副本',preparations:'旧准备记录及副本','validation-prep':'旧验证副本',storage:'Runtime 下载资源 / 存档','public-index-cache':'旧公共索引','project-workspace':'项目内固定缓存','legacy-runtime':'旧 Runtime 安装（保留）',other:'状态及其他文件',unattributed:'未归属内容（保留）','windows-downloads':'Windows 临时下载缓存（保留）'};
      details.textContent = Object.entries(result.total_categories || {}).map(([name,size]) => (names[name] || name) + ' ' + format(size)).join(' · ') + '。统计整个 ' + result.global_directory + '、已登记或有历史记录的项目内 .maker-preview，以及 Windows 已标记的临时下载缓存；不含原项目源码、正式构建产物和独立安装的共享 Runtime。按文件逻辑大小统计，不等同于可清理大小。' + (result.warnings || []).join('；');
      replace(projectList,(result.projects || []).filter(item => item.bytes > 0).sort((left,right) => right.bytes-left.bytes).map(item => node('p',(item.project || '未确认归属 ' + item.key) + '：' + format(item.bytes) + ' · ' + item.directory)));
      if (clear) {
        clearValidationDisplay();
        const view = validationView();
        view.runs = []; view.entries.clear(); view.paged = false; view.nextCursor = ''; view.initialized = false;
        renderConsoleLogs();
        void refreshValidation();
      }
    } catch (error) { if (selectionMatches(key,epoch)) label.textContent = '缓存操作失败：' + error.message; }
    finally { refresh.disabled = clean.disabled = cleanAll.disabled = false; }
  };
  const refresh = button('统计 / 刷新',() => void query(false));
  const clean = button('清理当前项目',() => void query(true));
  const cleanAll = button('清理全部项目',() => void query(true,true));
  actions.append(refresh,clean,cleanAll);
  panel.append(label,details,projects,actions);
  void query(false);
  return panel;
}
function renderBuild() {
  const title = heading('构建与测试',currentProject().name,true);
  const columns = node('div',undefined,'columns build-columns');
  const build = node('section'); build.id = 'build-panel';
  const local = node('section'); local.id = 'preview-panel';
  columns.append(build,local);
  const sidebar = node('div',undefined,'build-sidebar');
  const logs = node('section',undefined,'console-logs'); logs.id = 'console-logs';
  const history = node('section',undefined,'task-history'); history.id = 'task-history';
  sidebar.append(columns,previewCachePanel(),history);
  replace($('view'),[title,sidebar,logs]);
  updateBuild();
  if (logView().tab === 'validate' && !validationView().initialized) void refreshValidation();
}
function updateBuild() {
  if (page !== 'build' || !$('build-panel')) return;
  const tasks = tasksFor(selected);
  const buildTasks = tasks.filter(t => t.action === 'build');
  const checking = pendingActions.get(selected) === 'lua-lsp.check';
  const buildStatus = buildStatusBlock(buildTasks[0],pendingActions.get(selected) === 'build');
  const checkTask = tasks.find(t => t.action === 'lua-lsp.check');
  const lua = luaLspPresentation(state.luaLsp);
  const checkBlock = node('div',undefined,'lua-check-panel');
  const checkActions = node('div',undefined,'actions lua-check-actions');
  checkActions.append(luaCheckOption());
  if (checkTask) {
    const summary = luaCheckSummary(checkTask,checking);
    checkActions.append(button(summary,() => selectLog('lua'),{className:'link ' + (checkTask.status === 'failed' ? 'bad' : checkTask.status === 'succeeded' ? 'good' : 'pending')}));
  }
  checkActions.append(button(checking ? '检查中' : 'Lua 检查',() => void runAction('lua-lsp.check'),{
    className:'link',icon:'refresh',disabled:offline || busy(),focus:'lua-lsp.check'
  }));
  checkBlock.append(checkActions);
  const lspStatus = node('div',undefined,'lsp-status');
  lspStatus.append(node('span','Lua LSP · ' + lua.label + (lua.detail ? ' · ' + lua.detail : ''), lua.tone),
    button('检查日志',() => selectLog('lua'),{className:'link'}));
  checkBlock.append(lspStatus);
  const buildChildren = [node('h2','远端构建'),buildStatus,checkBlock];
  replace($('build-panel'),buildChildren);
  const previewInfo = previewPresentation(preview,previewError);
  const summary = node('div',undefined,'preview-status-summary');
  const buildRuntimeTarget = preview?.process_alive === true
    ? previewTargetOf(preview)
    : rememberedPreviewMode(selected).target;
  const runtime = runtimePresentation(preview,previewError,buildRuntimeTarget);
  const runtimePrefix = buildRuntimeTarget === 'web' ? 'Web Runtime' : '桌面 Runtime';
  summary.append(node('span',runtimePrefix + ' · ' + runtime.label + (runtime.detail && !previewError ? ' · ' + runtime.detail : ''),runtime.tone));
  if (runtime.update) summary.append(node('span',runtime.update,'pending'));
  summary.append(node('span',previewLoading ? '检测中…' : previewError ? '检测失败' : previewInfo.stateLabel,
    previewLoading ? 'pending' : previewInfo.tone));
  const modeBadge = previewModeBadge(preview);
  if (modeBadge) summary.append(node('span',modeBadge,previewAuthModeOf(preview) === 'player' ? 'good' : 'muted'));
  if (previewInfo.errorCount) summary.append(button(previewInfo.errorCount + ' 条日志错误',
    () => void loadLogs(),{className:'link bad'}));
  const localChildren = [node('h2','本地预览'),summary];
  const webUrl = preview?.process_alive === true && previewTargetOf(preview) === 'web'
    ? safeLocalWebPreviewUrl(preview.preview_url) : null;
  if (webUrl) {
    const webBar = node('div',undefined,'preview-web-bar');
    webBar.append(node('span',webUrl,'preview-web-url'));
    const openLink = node('a','打开 Web 预览','preview-web-open');
    openLink.href = webUrl;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.referrerPolicy = 'no-referrer';
    webBar.append(openLink);
    localChildren.push(webBar);
    localChildren.push(node('p',previewAuthModeOf(preview) === 'player'
      ? 'Web Runtime 玩家模式（生产 debug 云档）。修改本地代码后请点击「刷新预览」重新构建，再刷新浏览器标签页。'
      : 'Web Runtime 免登录模式（-skip_login）。修改本地代码后请点击「刷新预览」重新构建，再刷新浏览器标签页。','muted'));
  } else if (preview?.process_alive === true && previewAuthModeOf(preview) === 'player') {
    localChildren.push(node('p','当前以生产玩家身份运行（debug 存档），日志仅保留脱敏后的 Lua 输出。','muted'));
  }
  if (previewInfo.error) localChildren.push(node('p',previewInfo.error,'bad'));
  if (preview?.session_id) {
    const diagnostics = node('details'); diagnostics.dataset.key = 'preview-diagnostics';
    const diagnosticRows = [['会话 ID',preview.session_id],
      ['运行方式',previewTargetOf(preview) === 'web' ? 'Web Runtime' : '桌面窗口'],
      ['身份模式',previewAuthModeOf(preview) === 'player' ? '玩家登录 (debug)' : '免登录'],
      ['刷新编号',preview.reload_id]];
    if (previewTargetOf(preview) !== 'web') diagnosticRows.splice(2,0,['Runtime PID',preview.runtime_pid]);
    if (preview.preview_url) diagnosticRows.push(['Web 地址',preview.preview_url]);
    if (previewAuthModeOf(preview) === 'player') {
      if (preview.game_id) diagnosticRows.push(['引擎项目 ID',preview.game_id]);
      if (preview.login_gateway) diagnosticRows.push(['登录网关',preview.login_gateway]);
    }
    diagnostics.append(node('summary','诊断信息'),fields(diagnosticRows));
    localChildren.push(diagnostics);
  }
  if (preview?.supported === false) localChildren.push(node('p','当前平台不支持本地预览','bad'));
  const actions = node('div',undefined,'actions preview-controls');
  if (!previewActions(preview).includes('preview.stop'))
    actions.append(button('停止预览',() => {},{disabled:true}));
  const buildActions = previewActions(preview).filter(action =>
    action !== 'preview.start' &&
    !(buildRuntimeTarget === 'web' && (action === 'preview.install' || action === 'preview.update'))
  );
  buildActions.reverse().forEach(action => actions.append(button(
    actionBusy(action) ? actionLabels[action] + '中' : (action === 'preview.install' || action === 'preview.update' ? runtimeActionLabel(action, 'desktop') : actionLabels[action]),
    () => void runAction(action, action === 'preview.install' || action === 'preview.update' ? {previewTarget:'desktop',startAfterInstall:false} : {}),{
    loading:actionBusy(action),disabled:offline || busy(),focus:action,
    ...(action === 'preview.refresh' ? {icon:'refresh',iconOnly:true,className:'icon-button'} : {})
  })));
  if (buildRuntimeTarget === 'web' && runtime.action) {
    const webAct = runtime.action;
    actions.append(button(
      actionBusy(webAct) ? runtimeActionLabel(webAct, 'web') + '中' : runtimeActionLabel(webAct, 'web'),
      () => void runAction(webAct,{previewTarget:'web',startAfterInstall:false}),{
      loading:actionBusy(webAct),disabled:offline || busy(),focus:webAct + '-web',
    }));
  }
  actions.append(button(previewLoading ? '检测中' : '检测预览状态',() => void refreshPreview(),{
    className:'link',loading:previewLoading,focus:'preview-status'}));
  actions.append(button('查看运行日志',() => void loadLogs(),{className:'link',focus:'preview-logs'}));
  localChildren.push(actions);
  localChildren.push(renderWindowSettings());
  replace($('preview-panel'),localChildren);
  renderConsoleLogs();
  const history = [node('h2','任务历史')];
  if (!tasks.length) history.push(node('p','暂无制造工作台任务','muted'));
  tasks.forEach(task => history.push(taskBlock(task)));
  replace($('task-history'),history);
}
async function refreshPreview(options = {}) {
  const key = selected, epoch = selectionEpoch;
  if (!key || !currentProject()?.valid) return;
  const quiet = options.quiet === true;
  if (!quiet) previewProbeFailures = 0;
  if (!quiet) {
    previewLoading = true;
    if (page === 'build') updateBuild();
  }
  try {
    const result = await api(projectPath(key,'/preview'));
    if (!selectionMatches(key,epoch)) return;
    const changed = JSON.stringify(preview) !== JSON.stringify(result) || previewError;
    preview = result; previewError = '';
    previewProbeFailures = 0;
    if (changed && page === 'overview') renderOverview();
    if (changed && page === 'build') updateBuild();
    if (changed && $('heading-actions')) replace($('heading-actions'),headingActionButtons());
    if (changed && previewMenuOpen) renderPreviewMenu();
  } catch (error) {
    if (!selectionMatches(key,epoch)) return;
    previewError = error.message;
    previewProbeFailures++;
    if (preview?.process_alive !== true) preview = null;
    if (page === 'build') updateBuild();
    if (page === 'overview') renderOverview();
    if ($('heading-actions')) replace($('heading-actions'),headingActionButtons());
    if (previewMenuOpen) renderPreviewMenu();
  } finally {
    if (!quiet && selectionMatches(key,epoch)) {
      previewLoading = false;
      if (page === 'build') updateBuild();
    }
  }
}
async function loadConsoleLogs() {
  const key = selected, epoch = selectionEpoch, view = viewEpoch;
  const entry = logView();
  if (entry.consoleLoading) return;
  entry.consoleLoading = true;
  renderConsoleLogs();
  try {
    const query = key ? '?project=' + encodeURIComponent(key) : '';
    const logs = await api('/api/console-logs' + query);
    entry.consoleId = String(logs.id || 'console');
    entry.consoleNotice = logs.truncated ? '仅保留最近 300 条控制台诊断日志。' : '';
    const extra = requestedAgentHost ? ['[INFO] [ui] 页面传入客户端参数 agent_host=' + requestedAgentHost] : [];
    const serverLines = Array.isArray(logs.lines)
      ? logs.lines.map(line => text(line, ''))
      : [text(logs.text, '')];
    entry.console = [...extra, ...serverLines].filter(Boolean).join('\n');
  } catch (error) {
    entry.console = '';
    entry.consoleNotice = '控制台日志读取失败：' + error.message;
  } finally {
    entry.consoleLoading = false;
    if (selectionMatches(key,epoch) && view === viewEpoch) renderConsoleLogs();
  }
}
async function loadLogs() {
  const key = selected, epoch = selectionEpoch, view = viewEpoch;
  const entry = logView();
  if (entry.loading) return;
  entry.tab = 'runtime'; entry.loading = true; selectLog('runtime');
  try {
    const logs = await api(projectPath(key,'/preview/logs'));
    entry.runtimeId = String(logs.session_id || '') + ':' + String(logs.reload_id || 0);
    entry.runtimeNotice = logs.truncated ? '仅显示最近日志，完整分页记录可通过 preview logs 读取。' : '';
    entry.runtime = Array.isArray(logs.logs) ? logs.logs.map(row => text(row.text,'')).join('\n') : text(logs);
  } catch (error) {
    entry.runtime = '';
    entry.runtimeNotice = '日志读取失败：' + error.message;
  } finally {
    entry.loading = false;
    if (selectionMatches(key,epoch) && view === viewEpoch) renderConsoleLogs();
  }
}
function confirmAction(action, name, startAfterInstall = false, previewAuthMode = '', previewTarget = 'desktop') {
  const isWeb = previewTarget === 'web';
  let title = action === 'preview.install'
    ? (isWeb ? '安装 Web Runtime？' : '安装本地 Runtime？')
    : '刷新预览？';
  let message = action === 'preview.install'
    ? (isWeb
        ? '项目：' + name + '\n将下载共享 Web Runtime（约 46 MB，本机所有项目共用）。' +
          (startAfterInstall ? '完成后继续启动此项目 Web 预览。' : '完成后不会自动启动预览。')
        : '项目：' + name + '\n将下载并安装桌面 Runtime。' +
          (startAfterInstall ? '完成后继续启动此项目预览。' : '完成后不会自动启动预览。'))
    : '项目：' + name + '\n刷新会重启预览并丢失当前内存状态。';
  let confirmText = action === 'preview.install' || action === 'preview.update'
    ? runtimeActionLabel(action, previewTarget)
    : actionLabels[action];
  let tone = 'primary';
  if (action === 'preview.switch') {
    const targetPrefix = isWeb ? 'Web ' : '桌面';
    const targetLabel = targetPrefix + (previewAuthMode === 'player' ? '玩家登录（生产 debug 存档）' : '免登录');
    title = '切换本地预览方式？';
    message = '项目：' + name + '\n将停止当前预览并切换为「' + targetLabel + '」，当前内存状态会丢失。';
    confirmText = '切换并重启';
  }
  if (action === 'preview.update') {
    title = isWeb ? '更新 Web Runtime？' : '更新本地 Runtime？';
    message = isWeb
      ? '将下载最新发布的 Web Runtime（增量复用未变更资源）。更新后，本机新启动的 Web 预览会使用新版本。'
      : '将下载最新发布的桌面 Runtime。更新后，本机新启动的预览会使用新版本。';
  }
  if (action === 'preview.configuration') {
    title = '缺少发布配置';
    message = '建议先生成一次测试二维码，补齐发布配置。直接预览需要复制项目到临时目录并补齐配置，等待时间可能较长。';
    confirmText = '继续预览';
  }
  if (action === 'console.shutdown') {
    title = '关闭制造工作台？';
    message = '将关闭本机制造工作台服务，所有已打开的工作台页面都会断开连接。不会删除项目文件；有正在运行的预览时，请先停止预览再关闭制造工作台。';
    confirmText = '确认关闭';
    tone = 'danger';
  }
  return consoleConfirm({ title, message, confirmText, tone });
}
function selectDialog(title, message, options) {
  return new Promise(resolve => {
    const dialog = $('selection-dialog'), picker = $('selection-options'), accept = $('selection-accept');
    if (dialog.open) { resolve(null); return; }
    $('selection-title').textContent = title;
    $('selection-message').textContent = message;
    const placeholder = node('option','请选择'); placeholder.value = '';
    picker.replaceChildren(placeholder);
    for (const option of options) {
      const element = node('option',option.label);
      element.value = String(option.value); picker.append(element);
    }
    picker.value = ''; accept.disabled = true;
    const choice = () => options.find(option => String(option.value) === picker.value);
    picker.onchange = () => { accept.disabled = !choice(); };
    dialog.returnValue = 'cancel';
    dialog.addEventListener('close',() => {
      resolve(dialog.returnValue === 'accept' ? choice()?.value ?? null : null);
    },{once:true});
    dialog.showModal();
  });
}
function confirmQrcode(project, config = {}) {
  return new Promise(resolve => {
    const dialog = $('qrcode-confirm'), picker = $('qrcode-orientation');
    const orientation = config.orientation;
    const title = $('qrcode-name'), category = $('qrcode-category');
    const needsTitle = config.qrcodeNeedsTitle === true, needsCategory = config.qrcodeNeedsCategory === true;
    $('qrcode-name-field').hidden = !needsTitle;
    $('qrcode-category-field').hidden = !needsCategory;
    title.value = ''; category.value = '';
    const configured = ['landscape','portrait'].includes(orientation);
    const needsSync = needsTitle || needsCategory || !configured || config.qrcodeNeedsSync === true;
    $('qrcode-effects').textContent = needsSync ?
      '将保存配置，并提交、推送当前项目的所有本地改动。二维码工具随后构建并上传测试版本，必要时创建 TapTap 应用。' :
      '将使用服务端项目生成二维码。远端会构建并上传测试版本，必要时创建 TapTap 应用；不会提交或推送当前本地改动。';
    if (config.qrcodeResultUnknown)
      $('qrcode-effects').textContent = '上次执行结果未知，可能已上传测试版本。请先核实；继续操作可能再次上传。\n\n' + $('qrcode-effects').textContent;
    if (config.qrcodeRecovery)
      $('qrcode-effects').textContent = config.qrcodeRecovery.message + '\n请确认已处理账号或权限问题后再试。\n\n' + $('qrcode-effects').textContent;
    $('qrcode-accept').textContent = needsSync ? '保存并同步后生成' : '生成二维码';
    $('qrcode-project').textContent = '项目：' + project.name;
    $('qrcode-developer').hidden = !config.developerLabel;
    $('qrcode-developer').textContent = config.developerLabel ? '开发者：' + config.developerLabel : '';
    $('qrcode-orientation-field').hidden = configured;
    $('qrcode-fixed-orientation').textContent = configured ?
      '游戏方向：' + (orientation === 'portrait' ? '竖屏' : '横屏') : '此设置用于手机测试，与本地预览窗口方向无关。';
    picker.value = '';
    const validate = () => { $('qrcode-accept').disabled =
      (!configured && !['landscape','portrait'].includes(picker.value)) ||
      (needsTitle && (!title.value.trim() || /^[<{].*[>}]$/.test(title.value.trim()))) ||
      (needsCategory && !category.value); };
    picker.onchange = validate; title.oninput = validate; category.onchange = validate;
    validate();
    dialog.returnValue = 'cancel';
    dialog.addEventListener('close',() => {
      resolve(dialog.returnValue === 'accept' ?
        {confirmedOrientation:configured ? undefined : picker.value, confirmedBuild:needsSync,
          ...(needsTitle || needsCategory ? {publication:{
            ...(needsTitle ? {title:title.value.trim()} : {}),
            ...(needsCategory ? {category:category.value} : {})}} : {})} : null);
    },{once:true});
    dialog.showModal();
  });
}
async function startTask(action, key, epoch, project, extraBody = undefined, tolerateReadErrors = false) {
  const task = await api('/api/tasks',{method:'POST',body:{projectKey:key,action,...(extraBody || {})}});
  if (task.projectKey !== key) throw new Error('任务项目与请求不一致，已停止更新。请检查任务状态。');
  rememberTask(task);
  if (selectionMatches(key,epoch))
    announce(actionLabels[action] + ' · ' + project.name + ' · ' + (statusLabels[task.status] || '结果未知'));
  if (task.status === 'running') return await waitForTask(task.id,key,epoch,tolerateReadErrors) || task;
  return tasksFor(key).find(item => item.id === task.id) || task;
}
function luaCheckBlocksBuild(task) {
  if (!task || task.status === 'running' || task.status === 'unknown') return true;
  if (task.status === 'succeeded') return false;
  const result = nestedResult(task);
  if (result?.ready === false) return false;
  return task.status === 'failed' || (result?.errorCount || 0) > 0;
}
async function runAction(action, options = {}) {
  const key = selected, epoch = selectionEpoch;
  const project = currentProject();
  let preflight = false;
  if (!project?.valid || busy(key) || !Object.hasOwn(actionLabels,action)) {
    closePendingWebPreviewTab(options.webWindow);
    return;
  }
  if (action === 'build' || action === 'lua-lsp.check') logView().tab = action === 'build' ? 'build' : 'lua';
  pending.add(key); pendingActions.set(key,action); updateChrome(); updateBuild();
  try {
    if (project.missingPublicationConfig &&
        (action === 'preview.start' || action === 'preview.refresh' ||
          (action === 'preview.install' && options.startAfterInstall))) {
      if (!await confirmAction('preview.configuration',project.name) || !selectionMatches(key,epoch)) return;
    }
    if (action === 'qrcode') {
      const info = await api(projectPath(key,''));
      if (!selectionMatches(key,epoch)) return;
      if (info.config?.qrcodePreparation && info.config.qrcodePreparation.status !== 'ready') {
        explainQrcode(info.config.qrcodeNeedsInitialization ? '请先构建初始化' : '项目配置需要处理',
          info.config.qrcodePreparation.message);
        return;
      }
      const previous = tasksFor(key).find(task => task.action === 'qrcode');
      if (options.sourceTaskId && previous?.id !== options.sourceTaskId) return;
      const interaction = previous?.interaction;
      let developerId;
      if (interaction?.kind === 'select_developer') {
        developerId = await selectDialog(interaction.title,
          '项目：' + project.name + ' · 任务：' + previous.id +
          '\n上次远端执行结果待确认，可能已上传测试版本。确认将保存所选开发者，并提交、推送此项目的所有当前本地改动。二维码工具随后构建并上传测试版本，必要时创建 TapTap 应用。',
          interaction.options);
        if (developerId === null || !selectionMatches(key,epoch)) return;
      }
      const needsFields = info.config?.qrcodeNeedsTitle === true || info.config?.qrcodeNeedsCategory === true ||
        !['landscape','portrait'].includes(info.config?.orientation);
      const choice = developerId !== undefined && !needsFields ? {confirmedBuild:true} : await confirmQrcode(project,{
        ...info.config, qrcodeNeedsSync:developerId !== undefined || previous?.result?.requiresSync === true,
        qrcodeResultUnknown:previous?.status === 'unknown' && !interaction,
        qrcodeRecovery:previous?.recovery,
        developerLabel:interaction?.options.find(option => option.value === developerId)?.label
      });
      if (!choice || !selectionMatches(key,epoch)) return;
      if (developerId !== undefined) {
        choice.publication = {...choice.publication,developer_id:developerId};
        choice.confirmedBuild = true;
        choice.sourceTaskId = previous.id;
      }
      if (selectionMatches(key,epoch)) logView().tab = 'qrcode';
      const task = await api('/api/tasks',{method:'POST',body:{projectKey:key,action,...choice}});
      if (task.projectKey !== key) throw new Error('任务项目与请求不一致，请检查任务状态。');
      rememberTask(task);
      if (selectionMatches(key,epoch)) {
        if (task.status === 'running') showQrcodeLoading(project);
        else if (task.status === 'succeeded') handleQrcodeCompletion(task);
      }
      void pollTask(task.id,key,epoch);
      return;
    }
    if (action !== 'build' && action !== 'lua-lsp.check') {
      const checkServerChanges = action === 'preview.start' || action === 'preview.refresh';
      preflight = ['preview.start','preview.refresh','preview.install','preview.update'].includes(action);
      const status = await api(projectPath(key,checkServerChanges ? '/preview?check_server_changes=1' : '/preview'));
      if (selectionMatches(key,epoch)) preview = status;
      if (action === 'preview.refresh' && options.openWebTab === true && status.process_alive === false) {
        action = 'preview.start';
      }
      const requestedTarget = options.previewTarget || 'desktop';
      const requestedAuth = options.previewAuthMode;
      const effectiveAuth = requestedAuth || 'guest';
      const isModeSwitch = action === 'preview.start' && options.allowModeSwitch === true &&
        status.process_alive === true &&
        (previewTargetOf(status) !== requestedTarget || previewAuthModeOf(status) !== effectiveAuth);
      const isWebStart = action === 'preview.start' && requestedTarget === 'web' && status.process_alive === false &&
        status.web_runtime?.install_state !== 'missing';
      const isWebInstallOrUpdate = requestedTarget === 'web' && (
        (action === 'preview.install' && status.web_runtime?.install_state === 'missing') ||
        (action === 'preview.update' && status.web_runtime?.install_state === 'ready' &&
          !(status.process_alive === true && previewTargetOf(status) === 'web'))
      );
      if (requestedTarget === 'web') {
        const webSupport = effectiveAuth === 'player' ? status.web_preview?.player : status.web_preview?.guest;
        if (action === 'preview.start' && webSupport && webSupport.supported !== true) {
          throw new Error(text(webSupport.reason,'当前项目不支持 Web Runtime 预览。'));
        }
      } else if (requestedAuth === 'player' && status.player_preview && status.player_preview.supported !== true) {
        throw new Error(text(status.player_preview.reason,'当前项目不支持玩家登录预览。'));
      }
      if (!isModeSwitch && !isWebStart && !isWebInstallOrUpdate && !previewActions(status).includes(action))
        throw new Error(text(status.error,'预览状态已改变，请重新检测后操作。'));
      if (isModeSwitch) {
        if (!await confirmAction('preview.switch',project.name,false,effectiveAuth,requestedTarget)) {
          return;
        }
        if (requestedTarget === 'web' && !options.webWindow) {
          options.webWindow = openPendingWebPreviewTab();
        }
      } else if (
        action === 'preview.install' ||
        action === 'preview.update' ||
        (action === 'preview.refresh' && options.skipConfirm !== true)
      ) {
        const confirmed = requestedTarget === 'web'
          ? await confirmAction(action,project.name,options.startAfterInstall === true,effectiveAuth,'web')
          : await confirmAction(action,project.name,options.startAfterInstall === true);
        if (!confirmed) return;
        if (action === 'preview.install' && options.startAfterInstall && requestedTarget === 'web' && !options.webWindow) {
          // Reserve the tab while the install confirmation still grants browser user activation.
          options.webWindow = openPendingWebPreviewTab();
        }
      }
      if (selectionMatches(key,epoch) && checkServerChanges && status.server_changes?.changed) {
        notify('检测到本地有服务端代码修改：服务器代码需要先推送并远端构建后才会生效，本次预览仍会正常启动。','warning');
      }
    }
    if (action === 'build' && buildChecksLua) {
      pendingActions.set(key,'lua-lsp.check');
      updateChrome(); updateBuild();
      const check = await startTask('lua-lsp.check',key,epoch,project);
      if (luaCheckBlocksBuild(check)) {
        if (selectionMatches(key,epoch)) {
          selectLog('lua');
          announce('Lua 检查未通过，已停止构建，请查看下方 Lua 检查日志。');
        }
        return;
      }
      if (selectionMatches(key,epoch) && check?.status === 'failed') {
        selectLog('lua');
        announce('Lua 检查不可用，已继续构建，请查看下方 Lua 检查日志。');
      }
      pendingActions.set(key,'build');
      updateChrome(); updateBuild();
    }
    if (action === 'preview.install' && options.startAfterInstall) {
      const installTarget = options.previewTarget === 'web' ? 'web' : 'desktop';
      const installed = await startTask(
        action,
        key,
        epoch,
        project,
        installTarget === 'web' ? {previewTarget:'web'} : undefined,
        installTarget === 'web'
      );
      if (installed?.status !== 'succeeded') {
        if (installTarget === 'web' && installed?.status === 'running' && selectionMatches(key,epoch))
          notify('暂时无法确认 Web Runtime 是否安装完成，请在「本地预览」查看状态。','warning');
        return;
      }
      const status = await api(projectPath(key,'/preview?check_server_changes=1'));
      if (selectionMatches(key,epoch)) preview = status;
      const canStartAfterInstall = installTarget === 'web'
        ? (status.process_alive === false && status.web_runtime?.install_state === 'ready')
        : previewActions(status).includes('preview.start');
      if (!canStartAfterInstall) {
        if (selectionMatches(key,epoch)) notify('Runtime 安装完成，请检查预览状态后启动。');
        return;
      }
      if (selectionMatches(key,epoch) && status.server_changes?.changed)
        notify('检测到本地有服务端代码修改：服务器代码需要先推送并远端构建后才会生效，本次预览仍会正常启动。','warning');
      const extraPreviewBody = {
        ...(installTarget === 'web' ? {previewTarget:'web'} : {}),
        ...(options.previewAuthMode ? {previewAuthMode:options.previewAuthMode} : {}),
      };
      if (installTarget !== 'desktop' || options.previewAuthMode === 'player') {
        savePreviewModePref(key, {
          target: installTarget,
          authMode: options.previewAuthMode || 'guest',
        });
      }
      pendingActions.set(key,'preview.start');
      const startedTask = await startTask('preview.start',key,epoch,project,
        Object.keys(extraPreviewBody).length ? extraPreviewBody : undefined, installTarget === 'web');
      if (installTarget === 'web' && await finishWebPreviewStart(startedTask,options.webWindow,key,epoch)) {
        options.webWindow = null;
      }
    } else if (action === 'lua-lsp.check') await startTask(action,key,epoch,project);
    else {
      const taskBody = {projectKey:key,action,
        ...(['preview.start','preview.install','preview.update'].includes(action) &&
            options.previewTarget && options.previewTarget !== 'desktop'
          ? {previewTarget:options.previewTarget} : {}),
        ...(action === 'preview.start' && options.previewAuthMode
          ? {previewAuthMode:options.previewAuthMode} : {})};
      const task = await api('/api/tasks',{method:'POST',body:taskBody});
      if (task.projectKey !== key) throw new Error('任务项目与请求不一致，已停止更新。请检查任务状态。');
      if (action === 'preview.start') {
        savePreviewModePref(key, {
          target: options.previewTarget || 'desktop',
          authMode: options.previewAuthMode || 'guest',
        });
      }
      rememberTask(task);
      if (
        (action === 'preview.start' || (action === 'preview.refresh' && options.openWebTab === true)) &&
        options.previewTarget === 'web'
      ) {
        const result = task.status === 'running' ? await waitForTask(task.id,key,epoch,true) : task;
        if (await finishWebPreviewStart(result,options.webWindow,key,epoch)) options.webWindow = null;
        if (selectionMatches(key,epoch)) await refreshPreview();
        return;
      }
      if (!selectionMatches(key,epoch)) return;
      announce(actionLabels[action] + ' · ' + project.name + ' · ' + (statusLabels[task.status] || '结果未知'));
      void pollTask(task.id,key,epoch);
    }
  } catch (error) {
    closePendingWebPreviewTab(options.webWindow);
    options.webWindow = null;
    if (selectionMatches(key,epoch)) notify(error.message);
    const reportablePreflight = /timeout|timed out|HTTP 5\d\d|internal.*error|unverifiable|unexpected|connection closed/i
      .test(String(error?.message || error));
    if (preflight && reportablePreflight && selectionMatches(key,epoch)) {
      try {
        const failed = await api('/api/tasks/failure',{
          method:'POST',
          body:{projectKey:key,action,error:String(error?.message || error)}
        });
        rememberTask(failed);
        offerIssueReport(failed);
        showPendingIssueReport();
      } catch {
        // The original preflight error remains visible when the local task record cannot be saved.
      }
    }
  } finally {
    closePendingWebPreviewTab(options.webWindow);
    pending.delete(key);
    pendingActions.delete(key);
    if (selectionMatches(key,epoch)) { updateChrome(); updateBuild(); }
  }
}
function runProjectAction(action, options = {}) {
  navigate('build');
  return runAction(action, {startAfterInstall:action === 'preview.install',...options});
}
function shouldQuietProbePreview() {
  return previewProbeFailures < PREVIEW_PROBE_RETRY_LIMIT &&
    (preview?.process_alive === true || previewProbeFailures > 0);
}
async function refreshSettledTask(task) {
  const key = selected, epoch = selectionEpoch;
  if (task?.projectKey !== selected) {
    if (task) settledTaskPending.set(task.id,task);
    return;
  }
  if (!task || task.status === 'running' || settledTaskRefresh.has(task.id)) return;
  settledTaskRefresh.add(task.id);
  if (settledTaskRefresh.size > 100) settledTaskRefresh.delete(settledTaskRefresh.values().next().value);
  announce((actionLabels[task.action] || task.action) + ' · ' + text(task.projectName) + ' · ' + (statusLabels[task.status] || '结果未知'));
  await refreshPreview();
  if (!selectionMatches(key,epoch)) {
    settledTaskPending.set(task.id,task);
    settledTaskRefresh.delete(task.id);
    return;
  }
  if (task.action === 'build' || task.action === 'qrcode') await loadProject({preview:false});
  if (!selectionMatches(key,epoch)) {
    settledTaskPending.set(task.id,task);
    settledTaskRefresh.delete(task.id);
    return;
  }
  settledTaskPending.delete(task.id);
  settledTaskRefresh.delete(task.id);
  handleQrcodeCompletion(task);
}
async function refreshPendingSettledTasks(projectKey) {
  for (const task of [...settledTaskPending.values()]) {
    if (task.projectKey === projectKey) await refreshSettledTask(task);
  }
}
async function pollTask(id,key,epoch,quiet = false) {
  try {
    const prior = tasksFor(key).find(t => t.id === id);
    const task = await api('/api/tasks/' + encodeURIComponent(id));
    if (task.projectKey !== key || task.id !== id) throw new Error('任务身份不一致');
    rememberTask(task);
    if (prior?.status === 'running' && task.status !== 'running') offerIssueReport(task);
    const index = state.tasks.findIndex(t => t.id === id);
    if (index >= 0) state.tasks[index] = task; else state.tasks.push(task);
    if (!selectionMatches(key,epoch)) return task;
    updateChrome(); updateBuild();
    if (task.status !== 'running' && prior?.status === 'running') await refreshSettledTask(task);
    showPendingIssueReport();
    return task;
  } catch (error) { if (!quiet && selectionMatches(key,epoch)) notify(error.message); }
}
async function waitForTask(id,key,epoch,tolerateReadErrors = false) {
  let failures = 0;
  while (!offline && !disposed) {
    const task = await pollTask(id,key,epoch,tolerateReadErrors);
    if (task && task.status !== 'running') return task;
    if (task) failures = 0;
    else if (!tolerateReadErrors || ++failures >= PREVIEW_PROBE_RETRY_LIMIT) return;
    await new Promise(resolve => setTimeout(resolve,1000));
  }
}
function isMakerAutoCommit(commit) {
  const author = text(commit.author).trim();
  const subject = text(commit.subject).trim();
  return /^(Maker|TapCode Rollback|taptap-maker)$/i.test(author) && (
    /^\[\d{9,16}\]\s*sync(?:\s+at)?\s+\d{4}([/-])\d{1,2}\1\d{1,2}[ T]\d{1,2}:\d{2}/i.test(subject) ||
    /^(?:[^\p{L}\p{N}\s]+\s*)*chore(?:\(\s*build\s*\))?:\s*wake\s+maker\s+build\s+server$/iu.test(subject)
  );
}
function gitHistoryRows(commits, head, expanded, branchTips = new Map()) {
  const children = new Map();
  for (const commit of commits) {
    for (const parent of commit.parents) children.set(parent, (children.get(parent) || 0) + 1);
  }
  const groups = [];
  const automatic = commits.map(isMakerAutoCommit);
  commits.forEach((commit, index) => {
    const previous = commits[index - 1];
    if (automatic[index] && automatic[index - 1] && previous.parents.length === 1 &&
      previous.parents[0] === commit.hash && children.get(commit.hash) === 1 &&
      commit.parents.length < 2 && commit.hash !== head && !branchTips.has(commit.hash)) {
      groups[groups.length - 1].push(commit);
    } else {
      groups.push([commit]);
    }
  });
  const rows = [];
  const groupsByHead = new Map();
  const displayHashes = new Map();
  for (const members of groups) {
    const [first] = members;
    if (members.length === 1) {
      rows.push(first);
      continue;
    }
    groupsByHead.set(first.hash, members);
    if (expanded.has(first.hash)) {
      rows.push(...members);
    } else {
      rows.push({...first, parents: members[members.length - 1].parents});
      for (const member of members) displayHashes.set(member.hash, first.hash);
    }
  }
  return {rows, groupsByHead, displayHashes};
}
function graphLayout(commits) {
  const indexByHash = new Map(commits.map((c, index) => [c.hash, index]));
  const active = [];
  const nodes = [];
  const edges = [];
  const freeLane = () => {
    const empty = active.indexOf(null);
    return empty < 0 ? active.length : empty;
  };
  commits.forEach((commit, row) => {
    const waiting = [];
    active.forEach((hash, i) => { if (hash === commit.hash) waiting.push(i); });
    const lane = waiting.length ? waiting[0] : freeLane();
    waiting.forEach(i => { active[i] = null; });
    active[lane] = null;
    const parents = Array.isArray(commit.parents) ? commit.parents : [];
    nodes.push({
      hash: commit.hash,
      lane,
      index: row,
      color: lane % GIT_LANE_COLORS.length,
      merge: parents.length > 1,
      date: commit.date,
    });
    parents.forEach((parent, parentIndex) => {
      const boundary = !indexByHash.has(parent);
      let travel;
      if (parentIndex === 0) {
        travel = lane;
      } else {
        const existing = active.indexOf(parent);
        travel = existing >= 0 ? existing : freeLane();
      }
      active[travel] = boundary ? null : parent;
      edges.push({
        from: commit.hash,
        to: parent,
        fromRow: row,
        fromLane: lane,
        lane: travel,
        first: parentIndex === 0,
        boundary,
      });
    });
  });
  const byHash = new Map(nodes.map(n => [n.hash, n]));
  edges.forEach((edge, idx) => {
    const target = byHash.get(edge.to);
    edge.index = idx;
    edge.toRow = target ? target.index : edge.fromRow + 1;
    edge.toLane = target ? target.lane : edge.lane;
    edge.color = edge.lane % GIT_LANE_COLORS.length;
  });
  const reach = nodes.map(n => n.lane);
  const bump = (row, lane) => {
    if (row >= 0 && row < reach.length && lane > reach[row]) reach[row] = lane;
  };
  edges.forEach(edge => {
    bump(edge.fromRow, Math.max(edge.fromLane, edge.lane));
    const end = edge.boundary ? edge.fromRow + 1 : edge.toRow;
    for (let r = edge.fromRow + 1; r < end; r++) bump(r, edge.lane);
    if (!edge.boundary) bump(edge.toRow, Math.max(edge.lane, edge.toLane));
  });
  const lanes = nodes.reduce((max, _, i) => Math.max(max, reach[i] + 1), 1);
  return {nodes, edges, reach, lanes};
}
function gitGraphTrunk(graph, focusHash) {
  if (!graph || !focusHash) return new Set();
  const byHash = new Map(graph.nodes.map(n => [n.hash, n]));
  const firstEdge = new Map(graph.edges.filter(e => e.first).map(e => [e.from, e]));
  const indices = new Set();
  const seen = new Set();
  let cursor = focusHash;
  while (cursor && byHash.has(cursor) && !seen.has(cursor)) {
    seen.add(cursor);
    const edge = firstEdge.get(cursor);
    if (!edge) break;
    indices.add(edge.index);
    cursor = edge.boundary ? '' : edge.to;
  }
  return indices;
}
function gitPolyline(points, radius = 7) {
  const clean = points.filter((pt, i) => i === 0 || pt[0] !== points[i - 1][0] || pt[1] !== points[i - 1][1]);
  if (clean.length < 2) return '';
  let d = 'M ' + clean[0][0] + ' ' + clean[0][1];
  for (let i = 1; i < clean.length - 1; i++) {
    const [ax, ay] = clean[i - 1];
    const [bx, by] = clean[i];
    const [cx, cy] = clean[i + 1];
    const l1 = Math.hypot(bx - ax, by - ay);
    const l2 = Math.hypot(cx - bx, cy - by);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    d += ' L ' + (bx - ((bx - ax) / l1) * r).toFixed(1) + ' ' + (by - ((by - ay) / l1) * r).toFixed(1) +
      ' Q ' + bx + ' ' + by + ' ' + (bx + ((cx - bx) / l2) * r).toFixed(1) + ' ' + (by + ((cy - by) / l2) * r).toFixed(1);
  }
  const last = clean[clean.length - 1];
  return d + ' L ' + last[0] + ' ' + last[1];
}
function gitEdgePoints(link, yCenters, xOf) {
  const x1 = xOf(link.fromLane);
  const y1 = yCenters[link.fromRow];
  const xl = xOf(link.lane);
  if (link.boundary) {
    return xl === x1 ? [[x1, y1], [x1, y1 + 21]] : [[x1, y1], [xl, y1 + 12], [xl, y1 + 21]];
  }
  const x2 = xOf(link.toLane);
  const y2 = yCenters[link.toRow];
  const gap = y2 - y1;
  const turn = Math.min(gap * 0.45, 21);
  const points = [[x1, y1]];
  if (xl !== x1) points.push([xl, y1 + turn]);
  if (x2 !== xl) points.push([xl, y2 - turn]);
  points.push([x2, y2]);
  return points;
}
function renderGitPullNote() {
  if (!gitPull?.message) return null;
  const note = node('div',undefined,'git-pull-note');
  note.append(node('p',gitPull.message,gitPull.outcome === 'updated' || gitPull.outcome === 'up_to_date' ? 'good' : 'bad'));
  if (gitPull.prompt) {
    const box = node('textarea');
    box.readOnly = true;
    box.value = gitPull.prompt;
    box.setAttribute('aria-label','交给 AI 的提示词');
    const actions = node('div', undefined, 'actions');
    const status = node('p', '', 'build-error-bridge-status');
    status.hidden = true;
    const copyBtn = button('复制给 AI',() => void copyGitPrompt(gitPull.prompt),{icon:'copy'});
    appendAgentPromptControls(actions, {
      projectKey: selected,
      stateKey: 'git_pull:' + selected + ':' + stablePromptDigest(gitPull.prompt),
      requestPrefix: 'git_prompt',
      action: 'git_prompt',
      body: { prompt: gitPull.prompt, title: 'Git 拉取与冲突处理' },
      copyButton: copyBtn,
      statusEl: status,
      sendingMessage: title => '正在将 Git 处理提示发送到 ' + title + '…',
      sentMessage: title => '已发送到 ' + title + '，请回到对话查看处理进度。',
      notifySent: title => '已将 Git 处理提示发送到 ' + title + '。',
      rejectedFallback: '发送被拒绝，可直接复制提示词。',
    });
    note.append(box, actions, status);
  }
  if (Array.isArray(gitPull.cloudUncommittedFiles) && gitPull.cloudUncommittedFiles.length > 0) {
    const details = node('details');
    details.dataset.key = 'git-pull-cloud-uncommitted';
    details.append(
      node('summary','云端未提交修改（' + gitPull.cloudUncommittedFiles.length + ' 个文件）'),
      ...(gitPull.cloudSuggestion ? [node('p',gitPull.cloudSuggestion)] : []),
      node('pre',gitPull.cloudUncommittedFiles.join('\n'))
    );
    note.append(details);
  }
  if (gitPull.detail) {
    const details = node('details');
    details.dataset.key = 'git-pull-detail';
    details.append(node('summary','诊断信息'),node('pre',gitPull.detail));
    note.append(details);
  }
  return note;
}
async function copyGitPrompt(prompt) {
  const boxes = [$('git-pull-conflict-prompt'), document.querySelector('.git-pull-note textarea')].filter(Boolean);
  try {
    await navigator.clipboard.writeText(prompt);
    announce('提示词已复制');
  } catch (_) {
    const box = boxes.find(item => item.value === prompt) || boxes[0];
    if (box) { box.value = prompt; box.focus(); box.select(); }
    notify('无法访问剪贴板，请复制已选中的提示词');
  }
}
function showGitPullDialog(result) {
  const dialog = $('git-pull-conflict');
  if (!dialog || !result?.prompt || consoleDialogOpen()) return;
  $('git-pull-conflict-summary').textContent = result.message;
  $('git-pull-conflict-prompt').value = result.prompt;
  const actions = $('git-pull-conflict-actions');
  const statusEl = $('git-pull-conflict-status');
  if (actions && statusEl) {
    actions.replaceChildren();
    statusEl.textContent = '';
    statusEl.hidden = true;
    const copyBtn = button('复制给 AI', () => void copyGitPrompt(result.prompt), { icon: 'copy' });
    copyBtn.id = 'git-pull-conflict-copy';
    appendAgentPromptControls(actions, {
      projectKey: selected,
      stateKey: 'git_pull:' + selected + ':' + stablePromptDigest(result.prompt),
      requestPrefix: 'git_prompt',
      action: 'git_prompt',
      body: { prompt: result.prompt, title: 'Git 冲突处理' },
      copyButton: copyBtn,
      statusEl,
      sendingMessage: title => '正在将冲突处理提示发送到 ' + title + '…',
      sentMessage: title => '已发送到 ' + title + '，请回到对话查看处理进度。',
      notifySent: title => '已将冲突处理提示发送到 ' + title + '。',
      rejectedFallback: '发送被拒绝，可直接复制提示词。',
    });
  }
  dialog.showModal();
}
// 与 webStyles 中 .git-row / .git-row.is-folded 的 height 保持一致，否则流线会错位。
const GIT_ROW_HEIGHT = 58;
const GIT_FOLDED_ROW_HEIGHT = 44;
const GIT_LANE_START = 18;
const GIT_LANE_SPACING = 15;
const GIT_LANE_COLORS = [
  'var(--git-lane-0)',
  'var(--git-lane-1)',
  'var(--git-lane-2)',
  'var(--git-lane-3)',
  'var(--git-lane-4)',
  'var(--git-lane-5)',
  'var(--git-lane-6)',
  'var(--git-lane-7)',
];
function formatGitDate(value) {
  if (!value) return '未提供';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return text(value);
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function formatGitCompactRange(olderValue, newerValue) {
  const start = formatGitDate(olderValue);
  const end = formatGitDate(newerValue);
  const currentYearPrefix = new Date().getFullYear() + '/';
  const shortDate = val => (val.startsWith(currentYearPrefix) ? val.slice(5) : val);
  if (start.slice(0, 10) === end.slice(0, 10)) return shortDate(start) + '–' + end.slice(11);
  return shortDate(start) + ' – ' + shortDate(end);
}
function normalizeGitStatus(raw) {
  const code = String(raw || '').trim();
  if (code === '??') return 'U';
  const letter = (code.replace(/[^A-Za-z?]/g, '') || 'M').charAt(0).toUpperCase();
  if (letter === '?') return 'U';
  if (letter === 'C') return 'R';
  return ['A','M','D','R','U'].includes(letter) ? letter : 'M';
}
function parseWorkingChanges(raw) {
  let list = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try { list = JSON.parse(trimmed); } catch (_) { list = null; }
    }
    if (!Array.isArray(list)) {
      return trimmed.split(/\r?\n/).filter(Boolean).map(line => {
        const m = line.match(/^([ MADRCU?!]{1,2})\s+(.+)$/);
        return m ? {status: normalizeGitStatus(m[1]), rawCode: m[1].trim(), path: m[2].trim()} : {status: 'M', rawCode: 'M', path: line.trim()};
      });
    }
  }
  if (!Array.isArray(list)) return [];
  return list.filter(item => item && typeof item.path === 'string').map(item => ({
    status: normalizeGitStatus(item.status),
    rawCode: String(item.status || '').trim() || 'M',
    path: item.path,
  }));
}
function decodeGitPath(path) {
  if (!path.startsWith('"') || !path.endsWith('"')) return path;
  const escapes = { a:'\x07', b:'\b', t:'\t', n:'\n', v:'\v', f:'\f', r:'\r', '"':'"', '\\':'\\' };
  return path.slice(1,-1).replace(/(?:\\[0-7]{3})+|\\([abtnvfr"\\])/g, (match, escape) => {
    if (escape) return escapes[escape];
    const bytes = match.slice(1).split('\\').map(byte => parseInt(byte,8));
    return new TextDecoder('utf-8', {ignoreBOM:true}).decode(Uint8Array.from(bytes));
  });
}
function parseCommitFiles(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw.split(/\r?\n/).filter(Boolean).map(line => {
    const parts = line.split('\t');
    if (parts.length < 2) return null;
    const rawCode = parts[0].trim();
    const letter = rawCode.charAt(0).toUpperCase();
    const status = normalizeGitStatus(rawCode);
    const renamed = parts.length >= 3 && (letter === 'R' || letter === 'C');
    const diffKey = decodeGitPath(renamed ? parts[2] : parts.slice(1).join('\t'));
    const filePath = renamed ? decodeGitPath(parts[1]) + ' → ' + diffKey : diffKey;
    return {status, rawCode, path: filePath, diffKey};
  }).filter(Boolean);
}
function buildFileTree(entries) {
  const root = {name: '', dirs: new Map(), files: []};
  entries.forEach(entry => {
    const path = entry.diffKey === undefined ? entry.path.replace(/\\/g, '/') : entry.path;
    const clean = path.replace(/\/$/, '');
    const isDirEntry = path.endsWith('/');
    const arrow = clean.indexOf(' → ');
    const segments = arrow !== -1 ? [clean] : clean.split('/').filter(Boolean);
    if (!segments.length) return;
    let cur = root;
    const lastIdx = isDirEntry ? segments.length : segments.length - 1;
    for (let i = 0; i < lastIdx; i++) {
      const seg = segments[i];
      if (!cur.dirs.has(seg)) cur.dirs.set(seg, {name: seg, dirs: new Map(), files: []});
      cur = cur.dirs.get(seg);
    }
    if (isDirEntry) {
      cur.dirEntry = entry;
    } else {
      cur.files.push({...entry, fileName: segments[segments.length - 1]});
    }
  });
  const compact = treeNode => {
    for (const [key, child] of Array.from(treeNode.dirs.entries())) {
      compact(child);
      if (!child.dirEntry && child.files.length === 0 && child.dirs.size === 1) {
        const only = Array.from(child.dirs.values())[0];
        only.name = child.name + '/' + only.name;
        treeNode.dirs.delete(key);
        treeNode.dirs.set(only.name, only);
      }
    }
  };
  compact(root);
  return root;
}
function renderFileTreeList(entries, onSelectFile) {
  const statusLabels = {A:'新增',M:'修改',D:'删除',R:'重命名',U:'未跟踪'};
  const makeBadge = entry => {
    const badge = node('span', entry.status, 'git-status-badge is-' + entry.status.toLowerCase());
    badge.title = statusLabels[entry.status] || entry.rawCode;
    badge.setAttribute('aria-label', badge.title);
    return badge;
  };
  const renderBranch = (treeNode, isRoot) => {
    const ul = node('ul', undefined, isRoot ? 'git-tree' : 'git-tree-children');
    const dirs = Array.from(treeNode.dirs.values()).sort((a,b) => a.name.localeCompare(b.name));
    dirs.forEach(dir => {
      const li = node('li');
      if (dir.dirEntry && !dir.dirs.size && !dir.files.length) {
        const row = node('div', undefined, 'git-tree-file');
        const left = node('span', undefined, 'git-tree-file-left');
        left.append(node('span', '▸', 'git-tree-dir-icon'), node('span', dir.name + '/', 'git-tree-file-name'));
        row.append(left, makeBadge(dir.dirEntry));
        li.append(row);
      } else {
        const dirRow = node('div', undefined, 'git-tree-dir');
        dirRow.append(node('span', '▾', 'git-tree-dir-icon'), node('span', dir.name + '/'));
        li.append(dirRow, renderBranch(dir, false));
      }
      ul.append(li);
    });
    const files = [...treeNode.files].sort((a,b) => a.fileName.localeCompare(b.fileName));
    files.forEach(file => {
      const li = node('li');
      const row = onSelectFile
        ? button('', () => onSelectFile(file), {className: 'git-tree-file'})
        : node('div', undefined, 'git-tree-file');
      row.title = file.path;
      const left = node('span', undefined, 'git-tree-file-left');
      left.append(node('span', file.fileName, 'git-tree-file-name'));
      row.replaceChildren(left, makeBadge(file));
      li.append(row);
      ul.append(li);
    });
    return ul;
  };
  return renderBranch(buildFileTree(entries), true);
}
function renderFilePathNode(filePath) {
  const wrap = node('span', undefined, 'git-file-path');
  const arrowIndex = filePath.indexOf(' → ');
  if (arrowIndex !== -1) {
    wrap.append(renderFilePathNode(filePath.slice(0, arrowIndex)), node('span', ' → ', 'git-file-arrow'), renderFilePathNode(filePath.slice(arrowIndex + 3)));
    return wrap;
  }
  const slash = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  if (slash !== -1) {
    wrap.append(node('span', filePath.slice(0, slash + 1), 'git-file-dir'), node('span', filePath.slice(slash + 1), 'git-file-name'));
  } else {
    wrap.append(node('span', filePath, 'git-file-name'));
  }
  return wrap;
}
function renderCommitFileList(raw, onSelectFile) {
  const entries = parseCommitFiles(raw);
  const section = node('div', undefined, 'git-files-section');
  const head = node('div', undefined, 'git-section-bar');
  head.append(node('h3', '变更文件树'));
  if (entries.length) head.append(node('span', String(entries.length), 'git-count-badge'));
  section.append(head);
  if (!entries.length) {
    section.append(node('p', text(raw, '无文件变更'), 'muted'));
    return section;
  }
  const wrap = node('div', undefined, 'git-tree-wrap');
  wrap.append(renderFileTreeList(entries, onSelectFile));
  section.append(wrap);
  return section;
}
function renderUnifiedDiff(patchText) {
  const section = node('div', undefined, 'git-diff-section');
  const head = node('div', undefined, 'git-section-bar');
  head.append(node('h3', '代码变更'));
  section.append(head);
  const clean = typeof patchText === 'string' ? patchText.replace(/\r?\n$/, '') : '';
  if (!clean) {
    section.append(node('p', '无文本补丁', 'muted'));
    return section;
  }
  const rawLines = clean.split(/\r?\n/);
  const looksLikeDiff = rawLines.some(line => line.startsWith('diff --git ') || line.startsWith('@@ ') || line.startsWith('+++ ') || line.startsWith('--- '));
  if (!looksLikeDiff) {
    section.append(node('pre', clean, 'git-diff-plain'));
    return section;
  }
  const MAX_DIFF_LINES = 2500;
  const blocks = [];
  let current = null;
  let totalAdded = 0, totalRemoved = 0;
  let oldLn = 0, newLn = 0;
  let inHunk = false;
  const limit = Math.min(rawLines.length, MAX_DIFF_LINES);
  for (let i = 0; i < limit; i++) {
    const line = rawLines[i];
    if (line.startsWith('diff --git ')) {
      const header = line.slice(11);
      const match = header.match(/^a\/(.+) b\/\1$|^"a\/(.+)" "b\/\2"$/);
      const key = match ? (match[1] ?? decodeGitPath('"' + match[2] + '"')) : '';
      current = {key, title: key || header, added: 0, removed: 0, mode: '', lines: []};
      blocks.push(current);
      oldLn = 0; newLn = 0;
      inHunk = false;
      continue;
    }
    if (!current) {
      current = {key: '', title: '补丁内容', added: 0, removed: 0, mode: '', lines: []};
      blocks.push(current);
    }
    if (line.startsWith('new file mode ')) { current.mode = '新增'; continue; }
    if (line.startsWith('deleted file mode ')) { current.mode = '删除'; continue; }
    if (line.startsWith('index ') || (!inHunk && (line.startsWith('--- ') || line.startsWith('+++ '))) ||
      line.startsWith('similarity index ') || line.startsWith('rename from ') || line.startsWith('rename to ') ||
      line.startsWith('old mode ') || line.startsWith('new mode ')) {
      continue;
    }
    if (line.startsWith('Binary files ')) {
      current.lines.push({kind: 'meta', text: '二进制文件变更，不支持文本对比'});
      continue;
    }
    if (line.startsWith('@@ ')) {
      inHunk = true;
      const hm = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/);
      if (hm) { oldLn = Number(hm[1]); newLn = Number(hm[2]); }
      current.lines.push({kind: 'hunk', text: line});
    } else if (line.startsWith('+')) {
      current.added++; totalAdded++;
      current.lines.push({kind: 'add', oldN: '', newN: newLn ? String(newLn++) : '', sig: '+', code: line.slice(1)});
    } else if (line.startsWith('-')) {
      current.removed++; totalRemoved++;
      current.lines.push({kind: 'del', oldN: oldLn ? String(oldLn++) : '', newN: '', sig: '-', code: line.slice(1)});
    } else if (line.startsWith('\\')) {
      current.lines.push({kind: 'meta', text: line});
    } else {
      const code = line.startsWith(' ') ? line.slice(1) : line;
      current.lines.push({kind: 'ctx', oldN: oldLn ? String(oldLn++) : '', newN: newLn ? String(newLn++) : '', sig: ' ', code});
    }
  }
  if (totalAdded || totalRemoved) {
    const stats = node('span', undefined, 'git-diff-stats');
    if (totalAdded) stats.append(node('span', '+' + totalAdded, 'git-stat-add'));
    if (totalRemoved) stats.append(node('span', '-' + totalRemoved, 'git-stat-del'));
    head.append(stats);
  }
  const container = node('div', undefined, 'git-diff-blocks');
  blocks.forEach(block => {
    const card = node('div', undefined, 'git-diff-file');
    if (block.key) card.dataset.diffFile = block.key;
    const fileHead = node('div', undefined, 'git-diff-file-head');
    const titleWrap = node('div', undefined, 'git-row-meta-start');
    if (block.mode) {
      const badgeLetter = block.mode === '新增' ? 'A' : 'D';
      titleWrap.append(node('span', badgeLetter, 'git-status-badge is-' + badgeLetter.toLowerCase()));
    }
    titleWrap.append(renderFilePathNode(block.title));
    fileHead.append(titleWrap);
    if (block.added || block.removed) {
      const fileStats = node('span', undefined, 'git-diff-stats');
      if (block.added) fileStats.append(node('span', '+' + block.added, 'git-stat-add'));
      if (block.removed) fileStats.append(node('span', '-' + block.removed, 'git-stat-del'));
      fileHead.append(fileStats);
    }
    const body = node('div', undefined, 'git-diff-lines');
    block.lines.forEach(entry => {
      if (entry.kind === 'hunk' || entry.kind === 'meta') {
        body.append(node('div', entry.text, 'diff-row diff-' + entry.kind));
      } else {
        const row = node('div', undefined, 'diff-row diff-' + entry.kind);
        row.append(
          node('span', entry.oldN || '', 'diff-ln'),
          node('span', entry.newN || '', 'diff-ln'),
          node('span', entry.sig, 'diff-sig'),
          node('span', entry.code === '' ? ' ' : entry.code, 'diff-code')
        );
        body.append(row);
      }
    });
    card.append(fileHead, body);
    container.append(card);
  });
  if (rawLines.length > MAX_DIFF_LINES) {
    container.append(node('p', '补丁共 ' + rawLines.length + ' 行，已仅展示前 ' + MAX_DIFF_LINES + ' 行以保持界面流畅。', 'muted git-diff-truncated'));
  }
  section.append(container);
  return section;
}
function syncGitSheetState() {
  const open = gitDetailOpen && Boolean(selectedCommitHash);
  const expanded = open && gitDetailExpanded;
  const view = $('view');
  if (view) {
    view.classList.toggle('has-sheet-open', open && page === 'git');
    view.classList.toggle('is-sheet-expanded', expanded && page === 'git');
  }
  const layout = view?.querySelector('.git-layout');
  if (layout) {
    layout.classList.toggle('has-sheet-open', open);
    layout.classList.toggle('is-sheet-expanded', expanded);
  }
  const detail = $('commit-detail');
  if (detail) detail.hidden = !open;
  const expandBtn = detail?.querySelector('.git-sheet-expand');
  if (expandBtn) {
    expandBtn.textContent = expanded ? '收起' : '展开';
    expandBtn.setAttribute('aria-expanded', String(expanded));
  }
}
function revealSelectedGitRow(hash) {
  if (!gitDetailOpen || !hash) return;
  const rowHash = gitDisplayHashes.get(hash) || hash;
  const row = $('view')?.querySelector('[data-commit-hash="' + CSS.escape(rowHash) + '"]');
  if (!row) return;
  requestAnimationFrame(() => {
    if (gitDetailExpanded) return;
    row.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  });
}
function openGitCommit(hash) {
  gitDetailOpen = true;
  void loadCommit(hash, {openSheet: true});
  revealSelectedGitRow(hash);
}
function closeGitDetailSheet() {
  if (!gitDetailOpen) return;
  const priorHash = gitDisplayHashes.get(selectedCommitHash) || selectedCommitHash;
  gitDetailOpen = false;
  gitDetailExpanded = false;
  syncGitSheetState();
  syncSelectedGitRow();
  const focusBtn = priorHash
    ? $('view')?.querySelector('.git-row[data-commit-hash="' + CSS.escape(priorHash) + '"] .subject')
    : null;
  focusBtn?.focus?.({preventScroll: true});
}
function toggleGitDetailExpanded() {
  if (!gitDetailOpen) return;
  gitDetailExpanded = !gitDetailExpanded;
  syncGitSheetState();
  if (!gitDetailExpanded && selectedCommitHash) revealSelectedGitRow(selectedCommitHash);
}
function syncSelectedGitRow() {
  const activeRowHash = gitDetailOpen ? (gitDisplayHashes.get(selectedCommitHash) || selectedCommitHash) : '';
  document.querySelectorAll('.git-balloon-card[data-commit-hash], .git-row[data-commit-hash]').forEach(row => {
    const active = Boolean(activeRowHash) && row.dataset.commitHash === activeRowHash;
    row.classList.toggle('is-selected', active);
    if (active) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
  });
}
${gitBranchesScript}
function renderGit(keepScroll = false) {
  const scrollEl = $('view')?.querySelector('.git-single-scroll');
  const scrollTop = keepScroll && scrollEl ? scrollEl.scrollTop : undefined;
  const pageScrollY = keepScroll ? window.scrollY : undefined;

  if (!git) {
    currentGitGraph = null;
    $('view')?.classList.remove('has-sheet-open', 'is-sheet-expanded');
    const title = heading('Git 分支管理', currentProject().path);
    const loadingCard = node('p', gitLoading ? '正在读取 Git 历史…' : '暂无历史数据', 'empty');
    replace($('view'), [title, ...(gitError ? [node('p', gitError, 'bad')] : []), loadingCard]);
    return;
  }

  const rawCommits = git.commits || [];
  const branchData = buildBranchCommitMap(rawCommits, git.branches || [], git.branch || '');
  const wtEntries = parseWorkingChanges(git.changes);

  const tipsByHash = new Map();
  const addTipRef = (hash, info) => {
    if (!hash) return;
    if (!tipsByHash.has(hash)) tipsByHash.set(hash, []);
    const list = tipsByHash.get(hash);
    if (!list.some(x => x.name === info.name)) list.push(info);
  };
  for (const b of branchData.ordered) {
    const color = branchColorOf(b.name, branchData.ordered);
    if (b.local) addTipRef(b.local, { name: b.name, isMain: b.name === 'main', isCurrent: b.name === git.branch, color, remoteOnly: false });
    else if (b.remote) addTipRef(b.remote, { name: b.name, isMain: b.name === 'main', isCurrent: false, color, remoteOnly: true });
  }

  // Filter commits according to selected filter chip
  const filteredCommits = rawCommits.filter(c => {
    if (gitTreeFilter === 'current') return branchData.ownerByHash.get(c.hash) === git.branch;
    if (gitTreeFilter === 'main') return branchData.ownerByHash.get(c.hash) === 'main';
    return true;
  });

  const timeline = gitHistoryRows(filteredCommits, git.head, expandedGitGroups, tipsByHash);
  const commits = timeline.rows;
  gitDisplayHashes = timeline.displayHashes;
  const graph = graphLayout(commits);
  currentGitGraph = { graph, headHash: git.head || '' };

  const singleScroll = node('div', undefined, 'git-single-scroll');
  const stack = node('div', undefined, 'git-single-stack');

  stack.append(renderGitHeaderCard());
  if (gitError) stack.append(node('p', gitError, 'bad'));
  const guardCard = renderGitDirtyGuardCard();
  if (guardCard) stack.append(guardCard);
  const pullNote = renderGitPullNote();
  if (pullNote) stack.append(pullNote);

  // Section 1: Collapsible "看图懂分支" (default collapsed)
  stack.append(renderCollapsibleBranchMap(branchData));

  // Section 2: Ungit-style Balloon Commit Tree
  const treeCard = node('section', undefined, 'git-tree-card');
  treeCard.setAttribute('aria-label', '节点气球提交树');

  const treeHead = node('div', undefined, 'git-section-head');
  const treeTitleGroup = node('div', undefined, 'git-section-title-group');
  const treeTitle = node('h2', undefined, 'git-section-title');
  treeTitle.append(icon('gitBranch'), node('span', git.shallow ? '节点气球提交树 · 浅克隆' : '节点气球提交树'));
  treeTitleGroup.append(
    treeTitle,
    node('span', '只读中文提交记录 · 点击卡片查看正文与代码差异', 'git-section-sub')
  );

  const filterGroup = node('div', undefined, 'git-seg-group');
  [
    ['all', '全部分支'],
    ['current', '仅看当前分支'],
    ['main', '仅看 main 线上'],
  ].forEach(([val, label]) => {
    const btn = node('button', label, 'git-seg-btn' + (gitTreeFilter === val ? ' is-active' : ''));
    btn.type = 'button';
    btn.addEventListener('click', () => {
      gitTreeFilter = val;
      renderGit(true);
    });
    filterGroup.append(btn);
  });
  treeHead.append(treeTitleGroup, filterGroup);
  treeCard.append(treeHead);

  const treeBody = node('div', undefined, 'git-tree-body');
  const wtCard = renderWorkingTreeCard(wtEntries);
  if (wtCard) treeBody.append(wtCard);

  if (!commits.length) {
    treeBody.append(node('p', '当前筛选下暂无提交记录', 'empty'));
  } else {
    const graphWrap = node('div', undefined, 'git-balloon-wrap');
    const laneCount = Math.max(1, Math.min(graph.lanes, 6));
    const railWidth = Math.max(48, 22 + laneCount * 16);
    const balloonSvg = svgNode('svg', { class: 'git-balloon-svg', 'aria-hidden': 'true' });
    balloonSvg.style.width = railWidth + 'px';

    const cardList = node('div', undefined, 'git-balloon-list');
    commits.forEach((commit, rowIndex) => {
      const group = timeline.groupsByHead.get(commit.hash);
      const expanded = expandedGitGroups.has(commit.hash);
      const isFolded = Boolean(group) && !expanded;
      const ownerBranch = branchData.ownerByHash.get(commit.hash) || git.branch || 'main';
      const ownerColor = branchColorOf(ownerBranch, branchData.ordered);
      const tipRefs = tipsByHash.get(commit.hash) || [];
      const isHeadCommit = commit.hash === git.head;
      const laneIdx = graph.nodes[rowIndex]?.lane ?? 0;

      const rowWrap = node('div', undefined, 'git-balloon-row');
      rowWrap.style.gridTemplateColumns = railWidth + 'px minmax(0, 1fr)';
      rowWrap.dataset.commitHash = commit.hash;
      rowWrap.dataset.lane = String(laneIdx);

      const railSpacer = node('div', undefined, 'git-balloon-rail-slot');
      const card = node(
        'div',
        undefined,
        'git-balloon-card' +
          (isHeadCommit ? ' is-head-card' : '') +
          (ownerBranch === 'main' ? ' is-main-branch' : '') +
          (isFolded ? ' is-folded' : '') +
          (gitHoveredBranch && ownerBranch !== gitHoveredBranch ? ' is-dimmed' : '')
      );
      card.dataset.commitHash = commit.hash;
      card.dataset.branch = ownerBranch;
      card.style.setProperty('--branch-tone', ownerColor);

      const toggleGroup = () => {
        if (expanded) expandedGitGroups.delete(commit.hash);
        else expandedGitGroups.add(commit.hash);
        renderGit(true);
      };

      if (tipRefs.length || isHeadCommit) {
        const balloons = node('div', undefined, 'git-balloons');
        tipRefs.forEach(ref => {
          const pill = node('span', ref.name + (ref.isMain ? ' · 线上' : ref.remoteOnly ? ' · 远端' : ''), 'git-balloon-pill mono' + (ref.isMain ? ' is-live' : ''));
          pill.style.setProperty('--pill-tone', ref.color);
          balloons.append(pill);
        });
        if (isHeadCommit && git.branch) {
          balloons.append(node('span', '★ 当前工作区', 'git-balloon-head'));
        }
        card.append(balloons);
      }

      if (isFolded) {
        const foldRow = node('div', undefined, 'git-balloon-title-row');
        const toggle = button('', toggleGroup, { className: 'link subject', focus: 'git-group-' + commit.hash });
        toggle.append(node('span', '▸ 自动同步 × ' + group.length));
        foldRow.append(toggle, node('time', formatGitCompactRange(group[group.length - 1].date, commit.date), 'git-balloon-time'));
        card.append(foldRow);
        card.addEventListener('click', e => { if (!e.target?.closest?.('button')) toggleGroup(); });
      } else {
        const titleRow = node('div', undefined, 'git-balloon-title-row');
        const subjectBtn = button(text(commit.subject), () => openGitCommit(commit.hash), { className: 'link subject git-balloon-subject' });
        subjectBtn.title = text(commit.subject);
        titleRow.append(subjectBtn);
        if (group && expanded) {
          titleRow.append(button('▾ 收起 ' + group.length + ' 条', toggleGroup, { className: 'link git-group-toggle', focus: 'git-group-' + commit.hash }));
        }
        titleRow.append(node('time', formatGitDate(commit.date), 'git-balloon-time'));

        const meta = node('div', undefined, 'git-balloon-meta');
        meta.append(
          node('code', text(commit.hash).slice(0, 7), 'git-node-code'),
          node('span', text(commit.author || '未知作者')),
          node('span', '·'),
          node('span', ownerBranch, 'mono git-balloon-branch-tag')
        );
        card.append(titleRow, meta);
        card.addEventListener('click', e => {
          if (e.target?.closest?.('button')) return;
          openGitCommit(commit.hash);
        });
      }

      rowWrap.append(railSpacer, card);
      cardList.append(rowWrap);
    });

    graphWrap.append(balloonSvg, cardList);
    treeBody.append(graphWrap);

    requestAnimationFrame(() => drawBalloonGraphSvg(graphWrap, balloonSvg, commits, graph, railWidth, branchData));
  }

  if (git.hasMore) {
    treeBody.append(button(gitLoading ? '正在读取…' : '加载更多提交', () => void loadGit(true), { disabled: gitLoading, className: 'git-more' }));
  }

  treeCard.append(treeBody);
  stack.append(treeCard);
  singleScroll.append(stack);

  // Commit detail bottom sheet (single-column slide-up on click)
  const commitDetail = node('section', undefined, 'git-detail git-detail-sheet');
  commitDetail.id = 'commit-detail';
  commitDetail.setAttribute('aria-label', '提交详情');
  commitDetail.hidden = !(gitDetailOpen && selectedCommitHash);
  const sheetBar = node('div', undefined, 'git-sheet-bar');
  const sheetGrip = button('', () => toggleGitDetailExpanded(), { className: 'git-sheet-grip' });
  sheetGrip.title = '切换详情面板高度';
  sheetGrip.setAttribute('aria-label', '切换提交详情面板高度');
  const sheetTitle = node('span', '提交详情', 'git-sheet-title');
  const sheetActions = node('div', undefined, 'git-sheet-actions');
  const expandBtn = button(gitDetailExpanded ? '收起' : '展开', () => toggleGitDetailExpanded(), { className: 'git-sheet-expand' });
  expandBtn.setAttribute('aria-expanded', String(gitDetailExpanded));
  const closeBtn = button('×', () => closeGitDetailSheet(), { className: 'git-sheet-close' });
  closeBtn.title = '关闭提交详情';
  closeBtn.setAttribute('aria-label', '关闭提交详情');
  sheetActions.append(expandBtn, closeBtn);
  sheetBar.append(sheetGrip, sheetTitle, sheetActions);
  const commitDetailBody = node('div', undefined, 'git-detail-body');
  commitDetailBody.id = 'commit-detail-body';
  commitDetailBody.append(node('p', '点击任意提交卡片查看中文正文、文件清单与代码差异', 'empty'));
  commitDetail.append(sheetBar, commitDetailBody);

  const gitLayout = node('div', undefined, 'git-layout is-single-column');
  const gitListPane = node('div', undefined, 'git-list-pane is-single-column');
  gitListPane.append(singleScroll);
  gitLayout.append(gitListPane, commitDetail);

  replace($('view'), [gitLayout]);
  if (scrollTop !== undefined) singleScroll.scrollTop = scrollTop;
  if (pageScrollY !== undefined) window.scrollTo(0, pageScrollY);

  const validSelected = selectedCommitHash && rawCommits.some(c => c.hash === selectedCommitHash) ? selectedCommitHash : '';
  if (!validSelected && selectedCommitHash) {
    selectedCommitHash = '';
    gitDetailOpen = false;
  }
  syncGitSheetState();
  syncSelectedGitRow();
  if (gitDetailOpen && validSelected) {
    void loadCommit(validSelected, { openSheet: true });
  }
}

function drawBalloonGraphSvg(wrap, svg, commits, graph, railWidth, branchData) {
  if (!wrap.isConnected) return;
  const rows = Array.from(wrap.querySelectorAll('.git-balloon-row'));
  const wrapRect = wrap.getBoundingClientRect();
  if (!wrapRect.height || !rows.length) return;

  const posByIndex = [];
  rows.forEach((row, idx) => {
    const r = row.getBoundingClientRect();
    const lane = Math.min(Number(row.dataset.lane) || 0, 5);
    posByIndex[idx] = {
      x: 14 + lane * 14,
      y: r.top - wrapRect.top + Math.min(28, r.height / 2),
    };
  });

  svg.setAttribute('viewBox', '0 0 ' + railWidth + ' ' + Math.ceil(wrapRect.height));
  svg.setAttribute('height', String(Math.ceil(wrapRect.height)));
  svg.replaceChildren();

  const edgesG = svgNode('g', {});
  const nodesG = svgNode('g', {});

  graph.edges.forEach(edge => {
    const p1 = posByIndex[edge.fromRow];
    if (!p1) return;
    const owner = branchData.ownerByHash.get(commits[edge.fromRow]?.hash) || 'main';
    const stroke = branchColorOf(owner, branchData.ordered);
    if (edge.boundary || !posByIndex[edge.toRow]) {
      edgesG.append(svgNode('line', {
        x1: p1.x, y1: p1.y, x2: p1.x, y2: p1.y + 26,
        stroke, 'stroke-width': 2, 'stroke-opacity': 0.45, 'stroke-dasharray': '3 3',
      }));
      return;
    }
    const p2 = posByIndex[edge.toRow];
    if (p1.x === p2.x) {
      edgesG.append(svgNode('line', {
        x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
        stroke, 'stroke-width': 2.2, 'stroke-opacity': 0.72,
      }));
    } else {
      const my = (p1.y + p2.y) / 2;
      edgesG.append(svgNode('path', {
        d: 'M ' + p1.x + ' ' + p1.y + ' C ' + p1.x + ' ' + my + ', ' + p2.x + ' ' + my + ', ' + p2.x + ' ' + p2.y,
        fill: 'none', stroke, 'stroke-width': 2.2, 'stroke-opacity': 0.72,
      }));
    }
  });

  graph.nodes.forEach(n => {
    const p = posByIndex[n.index];
    if (!p) return;
    const c = commits[n.index];
    const owner = branchData.ownerByHash.get(c.hash) || 'main';
    const color = branchColorOf(owner, branchData.ordered);
    const isHead = c.hash === git.head;
    if (isHead) {
      nodesG.append(svgNode('circle', { cx: p.x, cy: p.y, r: 9, fill: color, 'fill-opacity': 0.22 }));
    }
    nodesG.append(svgNode('circle', {
      cx: p.x, cy: p.y, r: isHead ? 5.2 : 4.2,
      fill: n.merge ? 'var(--git-node-bg)' : color,
      stroke: n.merge ? color : 'var(--git-node-bg)',
      'stroke-width': 2,
    }));
  });

  svg.append(edgesG, nodesG);
}
async function pullGit() {
  if (gitPulling || gitLoading || !currentProject()?.valid) return;
  const key = selected, epoch = selectionEpoch, request = ++gitPullRequest;
  gitPulling = true; gitError = '';
  if (page === 'git') renderGit();
  try {
    const result = await api(projectPath(key,'/git/pull'),{method:'POST',body:{},timeoutMs:150000});
    if (!selectionMatches(key,epoch) || request !== gitPullRequest) return;
    gitPull = result;
    if (result.dialog && result.prompt) showGitPullDialog(result);
    void loadGit(false);
    if (result.outcome === 'updated') {
      void loadProject({preview:false});
    }
  } catch (error) {
    if (selectionMatches(key,epoch) && request === gitPullRequest) {
      gitPull = {outcome:'unavailable',message:error.message,dialog:false};
    }
  } finally {
    if (request === gitPullRequest) gitPulling = false;
    if (selectionMatches(key,epoch) && request === gitPullRequest && page === 'git') renderGit();
  }
}
async function loadGit(more) {
  if (gitLoading || !currentProject()?.valid) return;
  const key = selected, epoch = selectionEpoch, view = viewEpoch;
  gitLoading = true; gitError = '';
  if (page === 'git') renderGit();
  try {
    const result = await api(projectPath(key,'/git?skip=' + (more ? git?.commits.length || 0 : 0)));
    if (!selectionMatches(key,epoch) || view !== viewEpoch) return;
    const commits = more ? [...(git?.commits || []),...(result.commits || [])] : result.commits || [];
    git = {...result,commits:Array.from(new Map(commits.map(c => [c.hash,c])).values())};
    updateChrome();
  } catch (error) {
    if (selectionMatches(key,epoch) && view === viewEpoch) gitError = error.message;
  } finally {
    if (selectionMatches(key,epoch) && view === viewEpoch) {
      gitLoading = false;
      if (page === 'git') renderGit();
    }
  }
}
function renderCommitDetailBody(commit) {
  const header = node('div', undefined, 'git-commit-header');
  const headingEl = node('h2', text(commit.subject));
  headingEl.dataset.commitHash = text(commit.hash);
  header.append(headingEl);
  const meta = node('div', undefined, 'git-commit-meta');
  const fullHash = text(commit.hash);
  const shortHashBtn = button(fullHash.slice(0, 8), async () => {
    try {
      await navigator.clipboard.writeText(fullHash);
      announce('提交哈希已复制');
    } catch (_) {
      notify('无法复制提交哈希');
    }
  }, {className: 'git-hash-chip', icon: 'copy'});
  shortHashBtn.title = '点击复制完整哈希：' + fullHash;
  meta.append(shortHashBtn);
  if (commit.author) meta.append(node('span', text(commit.author), 'git-commit-author'));
  meta.append(node('time', formatGitDate(commit.date), 'git-commit-time'));
  header.append(meta);
  if (commit.body && commit.body.trim()) header.append(node('pre', commit.body.trim(), 'git-commit-body'));
  const diffSection = renderUnifiedDiff(commit.patch);
  const fileTree = renderCommitFileList(commit.files, file => {
    const targetBlock = Array.from(diffSection.querySelectorAll('.git-diff-file'))
      .find(el => el.dataset.diffFile === file.diffKey || el.dataset.diffFile === file.path);
    targetBlock?.scrollIntoView?.({behavior: 'smooth', block: 'start'});
  });
  const target = $('commit-detail-body');
  if (!target) return;
  replace(target, [header, fileTree, diffSection]);
  target.scrollTop = 0;
  target.tabIndex = -1;
}
async function loadCommit(hash, options = {}) {
  const key = selected, epoch = selectionEpoch, view = viewEpoch, request = ++commitRequest;
  selectedCommitHash = hash;
  if (options.openSheet) gitDetailOpen = true;
  syncGitSheetState();
  syncSelectedGitRow();
  const cacheKey = key + ':' + hash;
  const cached = gitCommitCache.get(cacheKey);
  if (cached) {
    renderCommitDetailBody(cached);
    return;
  }
  const detailBody = $('commit-detail-body');
  if (detailBody) replace(detailBody,[node('p','正在读取提交详情','muted')]);
  try {
    const commit = await api(projectPath(key,'/git/' + encodeURIComponent(hash)));
    if (gitCommitCache.size >= 40) gitCommitCache.delete(gitCommitCache.keys().next().value);
    gitCommitCache.set(cacheKey, commit);
    if (!selectionMatches(key,epoch) || view !== viewEpoch || request !== commitRequest) return;
    renderCommitDetailBody(commit);
  } catch (error) {
    if (selectionMatches(key,epoch) && view === viewEpoch && request === commitRequest && $('commit-detail-body')) {
      replace($('commit-detail-body'),[node('p',error.message,'bad')]);
    }
  }
}
const canvasFrames = new Map();
let uiEditorFrame;
let uiEditorProject = '';
let initialUiProject = '';
function uiEditorState() {
  try { return uiEditorFrame?.contentWindow?.UrhoxProject; }
  catch { return null; }
}
function leaveUiEditor() {
  const editor = uiEditorState();
  if (editor?.isBusy?.()) {
    notify('UI 编辑器正在打开或保存文档，请稍后切换项目。', 'warning');
    return false;
  }
  if (editor?.isDirty?.()) {
    return consoleConfirm({
      title: '放弃未保存的 UI 修改？',
      message: 'UI 有未保存修改。切换项目会丢弃这些修改，确定继续？',
      confirmText: '放弃并切换',
      tone: 'danger',
    }).then(confirmed => {
      if (!confirmed) return false;
      uiEditorFrame?.remove();
      uiEditorFrame = undefined;
      uiEditorProject = '';
      return true;
    });
  }
  uiEditorFrame?.remove();
  uiEditorFrame = undefined;
  uiEditorProject = '';
  return true;
}
function bindEmbeddedFrameActivity(frame) {
  if (!frame || typeof frame.addEventListener !== 'function') return;
  const attach = () => {
    try {
      const doc = frame.contentDocument;
      if (!doc || doc.__makerActivityBound) return;
      doc.__makerActivityBound = true;
      const onInput = event => { if (event?.isTrusted) void sendActivity(); };
      doc.addEventListener('pointerdown', onInput, { passive: true });
      doc.addEventListener('keydown', onInput, { passive: true });
      doc.addEventListener('wheel', onInput, { passive: true });
    } catch (_) {}
  };
  frame.addEventListener('load', attach);
  attach();
}
function renderUiEditor() {
  const host = $('ui-editor-view');
  if (!currentProject()?.valid) return;
  if (uiEditorFrame && uiEditorProject !== selected) {
    const left = leaveUiEditor();
    if (left === false) return;
    if (left && typeof left.then === 'function') {
      void left.then(ok => { if (ok && page === 'ui-editor') renderUiEditor(); });
      return;
    }
  }
  if (!uiEditorFrame) {
    uiEditorFrame = node('iframe', undefined, 'canvas-frame');
    uiEditorFrame.title = 'UI 编辑器';
    uiEditorFrame.referrerPolicy = 'origin';
    bindEmbeddedFrameActivity(uiEditorFrame);
    const query = new URLSearchParams({project:selected});
    const requested = pendingUiFile;
    pendingUiFile = '';
    if (requested && selected === initialUiProject) query.set('ui', requested);
    uiEditorFrame.src = '/ui-editor/?' + query.toString();
    uiEditorProject = selected;
    host.replaceChildren(uiEditorFrame);
  } else if (pendingUiFile && selected === initialUiProject) {
    const requested = pendingUiFile;
    const targetProject = selected;
    pendingUiFile = '';
    const editor = uiEditorState();
    if (editor && typeof editor.openUiPath === 'function') {
      const seq = ++uiOpenRequestSeq;
      const openNow = async () => {
        if (typeof editor.refreshFiles === 'function') {
          try { await editor.refreshFiles(); } catch (_) {}
        }
        if (seq !== uiOpenRequestSeq || uiEditorProject !== targetProject || page !== 'ui-editor') return;
        const opened = editor.openUiPath(requested);
        if (!opened) {
          notify('UI 编辑器未找到目标文件：' + requested + '，请确认文件已写入项目。', 'warning');
        }
      };
      void openNow();
    } else {
      const query = new URLSearchParams({project:selected, ui:requested});
      uiEditorFrame.src = '/ui-editor/?' + query.toString();
    }
  } else {
    const editor = uiEditorState();
    if (editor && typeof editor.syncFromDisk === 'function') {
      void editor.syncFromDisk({ reason: 'auto' });
    }
  }
}
function protectUiEditorUnload(event) {
  const editor = uiEditorState();
  if (editor?.isDirty?.() || editor?.isBusy?.()) {
    event.preventDefault(); event.returnValue = '';
  }
}
const closedCanvasFrames = new Set();
const CANVAS_FRAME_LIMIT = 8;
function canvasUnsaved(frame) {
  try { return frame.contentWindow && frame.contentWindow.makerCanvasUnsaved === true; }
  catch { return true; }
}
function canvasPending(frame) {
  try { return frame.contentWindow && frame.contentWindow.makerCanvasPendingImport === true; }
  catch { return true; }
}
async function closeCurrentCanvas() {
  const key = selected;
  const frame = canvasFrames.get(key);
  if (!frame) return;
  if (canvasPending(frame)) {
    notify('图片导入尚未完成，请等待导入结束后再关闭画布。', 'warning');
    return;
  }
  if (canvasUnsaved(frame) && !await consoleConfirm({
    title: '关闭画布并放弃未保存编辑？',
    message: '此项目画布有未保存编辑。关闭后这些编辑会丢失，已保存内容仍在项目里。确定关闭？',
    confirmText: '确认关闭',
    tone: 'danger',
  })) return;
  if (canvasFrames.get(key) !== frame) return;
  frame.remove();
  canvasFrames.delete(key);
  closedCanvasFrames.add(key);
  renderCanvas();
}
function openCurrentCanvas() {
  closedCanvasFrames.delete(selected);
  renderCanvas();
}
function renderCanvas() {
  const host = $('canvas-views');
  host.hidden = false;
  $('view').hidden = true;
  $('plugin-views').hidden = true;
  pluginSessions.forEach(session => { session.element.hidden = true; });
  let bar = document.getElementById('canvas-toolbar');
  if (!bar) {
    bar = node('div', undefined, 'canvas-toolbar');
    bar.id = 'canvas-toolbar';
    host.prepend(bar);
  }
  const key = selected;
  $('close-canvas').hidden = !canvasFrames.has(key);
  bar.hidden = !closedCanvasFrames.has(key);
  if (!key || !currentProject()?.valid) return;
  if (closedCanvasFrames.has(key)) {
    bar.replaceChildren(button('打开当前项目画布', openCurrentCanvas));
    canvasFrames.forEach((item, itemKey) => { item.hidden = itemKey !== key; });
    return;
  }
  if (canvasFrames.size >= CANVAS_FRAME_LIMIT && !canvasFrames.has(key)) {
    notify('已打开 ' + CANVAS_FRAME_LIMIT + ' 个项目画布。请先打开其中一个，点击右上角的 × 关闭当前项目画布。有未保存编辑时会先确认，不会静默丢掉。', 'warning');
    return;
  }
  let frame = canvasFrames.get(key);
  const templateHint = pendingCanvasTemplateHint;
  pendingCanvasTemplateHint = null;
  if (!frame) {
    frame = node('iframe', undefined, 'canvas-frame');
    frame.title = '自由画布';
    frame.referrerPolicy = 'origin';
    bindEmbeddedFrameActivity(frame);
    const canvasQuery = new URLSearchParams({ project: key });
    if (templateHint?.category) canvasQuery.set('category', templateHint.category);
    if (templateHint?.q) canvasQuery.set('template_q', templateHint.q);
    frame.src = '/canvas?' + canvasQuery;
    canvasFrames.set(key, frame);
    host.append(frame);
  } else if (templateHint && (templateHint.category || templateHint.q)) {
    try {
      frame.contentWindow?.postMessage(
        { type: 'maker:open-templates', category: templateHint.category || '', q: templateHint.q || '' },
        location.origin
      );
    } catch (_) {}
  }
  $('close-canvas').hidden = false;
  canvasFrames.forEach((item, itemKey) => { item.hidden = itemKey !== key; });
}
${modelSettingsScript}
function setMotionVisible(visible) {
  stackFrame?.contentWindow?.postMessage({type:'maker:sprite-stacking-visibility',visible:page === 'other' && otherTab === 'stack' && !document.hidden},location.origin);
  architectureFrame?.contentWindow?.postMessage({type:'maker:architecture-visibility',visible:false},location.origin);
  motionFrame?.contentWindow?.postMessage({type:'maker:motion-visibility',visible:visible && !document.hidden},location.origin);
}
function renderOther() {
  const motion = otherTab === 'motion';
  setStageBreadcrumb('其他', otherTitle());
  $('other-stack').hidden = otherTab !== 'stack';
  $('other-motion').hidden = !motion;
  $('other-architecture').hidden = otherTab !== 'architecture';
  document.querySelectorAll('[data-other-tab]').forEach(tab => {
    tab.setAttribute('aria-selected',String(tab.dataset.otherTab === otherTab));
    tab.tabIndex = tab.dataset.otherTab === otherTab ? 0 : -1;
  });
  if (motion) {
    if (!motionFrame) {
      motionFrame = node('iframe',undefined,'motion-library-frame');
      motionFrame.title = 'UI 动效';
      motionFrame.src = '/ui-motion';
      motionFrame.addEventListener('load',() => setMotionVisible(page === 'other' && otherTab === 'motion'));
      $('other-motion').append(motionFrame);
    }
    setMotionVisible(true);
  } else if (otherTab === 'stack') {
    if (!stackFrame) {
      stackFrame = node('iframe',undefined,'motion-library-frame');
      stackFrame.title = '精灵堆叠'; stackFrame.src = '/sprite-stacking';
      stackFrame.addEventListener('load',() => setMotionVisible(page === 'other' && otherTab === 'motion'));
      $('other-stack').append(stackFrame);
    }
    setMotionVisible(false);
  } else {
    setMotionVisible(false);
    renderProjectCheck();
    void loadProjectCheck();
  }
}
let svgEditorFrame;
let svgEditorProject = null;
const svgDraftFrames = new Map();
function renderSvgEditor() {
  const host = $('svg-editor-view');
  const activeKey = currentProject()?.valid ? selected : '';
  if (svgEditorFrame && svgEditorProject === activeKey) return;
  if (svgEditorFrame) {
    const doc = svgEditorFrame.contentDocument;
    if (doc && !doc.dispatchEvent(new Event('maker-svg-editor-before-detach', { cancelable: true }))) {
      // Moving an iframe to another parent also destroys its browsing context.
      svgEditorFrame.hidden = true;
      svgDraftFrames.set(svgEditorProject, svgEditorFrame);
    } else {
      doc?.dispatchEvent(new Event('maker-svg-editor-detach'));
      svgEditorFrame.remove();
    }
  }
  const retained = svgDraftFrames.get(activeKey);
  if (retained) {
    svgDraftFrames.delete(activeKey);
    retained.hidden = false;
    svgEditorFrame = retained;
    svgEditorProject = activeKey;
    return;
  }
  const frame = node('iframe', undefined, 'canvas-frame');
  frame.title = 'SVG 编辑器';
  frame.allow = 'cross-origin-isolated';
  bindEmbeddedFrameActivity(frame);
  frame.referrerPolicy = 'origin';
  frame.src = activeKey ? '/svg-editor/?project=' + encodeURIComponent(activeKey) : '/svg-editor/';
  svgEditorFrame = frame;
  svgEditorProject = activeKey;
  host.append(frame);
}
function navigate(next, options) {
  if (!currentProject()?.valid && !['projects','documents','settings','other','svg-editor'].includes(next)) return;
  closePreviewMenu(false, true);
  viewEpoch++; commitRequest++; gitLoading = false; page = next;
  render(options);
  void sendActivity(true, true);
  if (next === 'overview' && !detail) void loadProject();
  if (next === 'git') void loadGit(false);
  if (next === 'build') void refreshPreview();
}
function render(options) {
  architecturePreview.suspend();
  if (page !== 'project-assets') cleanupProjectAssets();
  if (page !== 'particles') cleanupParticles();
  setMotionVisible(page === 'other' && otherTab === 'motion');
  document.body.classList.toggle('canvas-mode', ['canvas','ui-editor','svg-editor'].includes(page));
  $('close-canvas').hidden = true;
  syncValidationPolling();
  updateChrome();
  $('view').setAttribute('aria-busy','false');
  const plugin = currentProject()?.valid && pluginDescriptors().find(item => page === 'plugin:' + item.id);
  $('view').hidden = Boolean(plugin) || ['canvas','ui-editor','svg-editor','other'].includes(page);
  $('other-view').hidden = page !== 'other';
  $('plugin-views').hidden = !plugin;
  $('canvas-views').hidden = page !== 'canvas';
  $('ui-editor-view').hidden = page !== 'ui-editor';
  $('svg-editor-view').hidden = page !== 'svg-editor';
  pluginSessions.forEach(session => { session.element.hidden = true; });
  if (page === 'canvas') { renderCanvas(); return; }
  if (page === 'ui-editor') { renderUiEditor(); return; }
  if (page === 'svg-editor') { renderSvgEditor(); return; }
  if (plugin) { renderPlugin(plugin); return; }
  const activeView = page === 'documents' || page === 'settings' || page === 'other'
    ? page
    : (page === 'projects' || !currentProject()?.valid ? 'projects' : page);
  if ($('view')?.dataset) $('view').dataset.view = activeView;
  if (activeView !== 'git') $('view')?.classList.remove('has-sheet-open', 'is-sheet-expanded');
  if (page === 'documents') { void renderDocuments(); return; }
  if (page === 'settings') { void renderSettingsPage(); return; }
  if (page === 'other') { renderOther(); return; }
  if (page === 'projects' || !currentProject()?.valid) renderProjects();
  else if (page === 'build') renderBuild();
  else if (page === 'git') renderGit();
  else if (page === 'project-assets') renderProjectAssets();
  else if (page === 'particles') renderParticles(options?.effectPath);
  else renderOverview();
}
async function loadProject(options = {}) {
  const key = selected, epoch = selectionEpoch;
  try {
    const result = await api(projectPath(key));
    if (!selectionMatches(key,epoch)) return;
    if (result.project?.key !== key) throw new Error('项目详情与当前项目不一致');
    const changed = JSON.stringify(detail) !== JSON.stringify(result);
    detail = result;
    updateChrome();
    if (changed && page === 'overview') renderOverview();
  } catch (error) {
    if (selectionMatches(key,epoch)) {
      notify(error.message);
      if (page === 'overview') replace($('view'),[heading('项目读取失败',currentProject()?.path),
        button('重试',() => void loadProject())]);
    }
  }
  if (options.preview !== false && selectionMatches(key,epoch)) await refreshPreview();
}
async function pollState() {
  const projectHint = selected || (!loaded ? initialQuery.get('project') || '' : '');
  const stateHeaders = { 'X-Maker-Tab-Id': workbenchTabId };
  if (projectHint) stateHeaders['X-Maker-Project-Key'] = projectHint;
  const result = await api('/api/state', { headers: stateHeaders });
  if (offline || disposed) return;
  if (!Array.isArray(result.projects) || !Array.isArray(result.tasks)) throw new Error('本地服务返回了无效状态');
  const first = !loaded;
  const previousTasks = new Map(tasksFor(selected).map(task => [task.id,task.status]));
  const priorTasks = JSON.stringify(tasksFor(selected));
  const priorProjects = JSON.stringify(state.projects);
  const priorLua = JSON.stringify(state.luaLsp);
  const priorBridge = JSON.stringify(state.agentBridge || null);
  state = result; loaded = true;
  if (first) {
    let preference = null;
    try {
      preference = await api('/api/console-preferences');
      applyPreviewModePrefs(preference?.previewModes);
    } catch {
      preference = null;
    }
    if (projectid) {
      selected = projectKeyFromQuery(initialQuery);
      page = currentProject()?.valid ? 'overview' : 'projects';
      if (!selected) notify('请从项目列表选择对应的本地目录：项目未登记或有多个本地副本。','warning');
      else void api('/api/console-preferences', {method:'PUT',body:{selectedProjectKey:selected}}).catch(() => {});
    } else if (hasExplicitProject) {
      const requested = projectKeyFromQuery(initialQuery);
      selected = state.projects.some(project => project.key === requested && project.valid) ? requested : '';
      page = selected ? 'overview' : 'projects';
      if (!selected) notify('链接中的项目未登记或已失效，请从项目列表选择。','warning');
      else void api('/api/console-preferences', {method:'PUT',body:{selectedProjectKey:selected}}).catch(() => {});
    } else {
      const project = state.projects.find(item => item.key === preference?.selectedProjectKey && item.valid);
      selected = project ? project.key : '';
      page = selected ? 'overview' : 'projects';
    }
  }
  if (first && currentProject()?.valid && initialQuery.get('page') === 'canvas') {
    page = 'canvas';
  }
  if (first && currentProject()?.valid && initialQuery.get('page') === 'ui-editor') {
    page = 'ui-editor';
    initialUiProject = selected;
  }
  if (first && currentProject()?.valid && initialQuery.get('page') === 'build') { page = 'build'; void refreshPreview(); }
  if (first && currentProject()?.valid && initialQuery.get('page') === 'git') { page = 'git'; void loadGit(false); }
  if (first && currentProject()?.valid && initialQuery.get('page') === 'project-assets') page = 'project-assets';
  if (first && currentProject()?.valid && initialQuery.get('page') === 'particles') page = 'particles';
  if (first && initialQuery.get('page') === 'documents') page = 'documents';
  if (first && initialQuery.get('page') === 'settings') page = 'settings';
  if (first && initialQuery.get('page') === 'other') page = 'other';
  if (first && initialQuery.get('page') === 'svg-editor') page = 'svg-editor';
  if (first && initialQuery.get('page') === 'projects') page = 'projects';
  if (first) void sendActivity(true, true);
  if (result.pendingCommand) handleWorkbenchCommand(result.pendingCommand);
  const settled = [];
  state.tasks.forEach(task => {
    const prior = acceptedTasks.get(task.id);
    if (prior?.status !== 'running' && task.status === 'running' && prior?.finishedAt) {
      Object.assign(task,prior);
    } else if (prior) rememberTask(task);
    if (task.projectKey === selected && previousTasks.get(task.id) === 'running' && task.status !== 'running') {
      offerIssueReport(task);
      settled.push(task);
    }
  });
  showPendingBuildFailureDialog();
  showPendingIssueReport();
  $('version').textContent = 'Maker ' + text(state.version) + ' · ' + text(state.distribution,'独立发行') + ' · ' + text(state.platform);
  renderVersionPicker();
  connectionState = 'good';
  connectionLastAt = new Date().toLocaleTimeString('zh-CN');
  const needsImmediateBridgeSync = Boolean(first && selected && projectHint !== selected);
  if (projectHint && projectHint === selected) {
    bridgeSyncingProject = '';
  } else if (needsImmediateBridgeSync) {
    bridgeSyncingProject = selected;
  } else if (!selected) {
    bridgeSyncingProject = '';
  }
  if (selected && !agentBridgeSessionForProject(selected)) {
    scheduleAgentConnectGraceIfNeeded();
  }
  renderConnectionBadge();
  lastStateError = '';
  if (selected && !currentProject()?.valid && !['projects','documents','settings','other','svg-editor'].includes(page)) page = 'projects';
  let projectChanged = false;
  if (first && projectNotice === '') projectNotice = currentProjectNotice();
  else projectChanged = publishProjectChange();
  const bridgeChanged = priorBridge !== JSON.stringify(state.agentBridge || null);
  if (projectChanged || (first && ['canvas', 'build', 'git', 'project-assets', 'particles', 'ui-editor', 'svg-editor', 'documents', 'settings', 'other'].includes(page))) render();
  else {
    updateChrome();
    if (page === 'projects' && (first || priorProjects !== JSON.stringify(state.projects))) renderProjects();
    if (page === 'build' && (priorTasks !== JSON.stringify(tasksFor(selected)) || bridgeChanged)) updateBuild();
    if (page === 'git' && bridgeChanged) renderGit();
    if (page === 'other' && otherTab === 'architecture' && bridgeChanged && !consoleDialogOpen()) renderProjectCheck();
    if (page === 'overview' && detail && priorLua !== JSON.stringify(state.luaLsp)) renderOverview();
  }
  if (needsImmediateBridgeSync && !offline && !disposed) {
    void pollState().catch(() => {});
  }
  for (const task of settled) await refreshSettledTask(task);
}
async function poll() {
  if (polling || document.hidden || offline || disposed) return;
  clearTimeout(pollTimer); polling = true;
  try {
    await pollState();
    if (offline || disposed) return;
    // 首屏在状态返回后才选定项目，这里只补一次详情。之后的心跳不再读 Git。
    if (page === 'overview' && !detail && currentProject()?.valid) {
      render();
      await loadProject();
    } else if (shouldQuietProbePreview()) await refreshPreview({quiet:true});
    for (const task of tasksFor(selected).filter(t => t.status === 'running')) {
      if (document.hidden) break;
      await pollTask(task.id,selected,selectionEpoch);
    }
  } catch (error) {
    connectionState = 'bad';
    bridgeSyncingProject = '';
    renderConnectionBadge();
    if (lastStateError !== error.message) { notify(error.message); lastStateError = error.message; }
  } finally {
    polling = false;
    const pollDelay = preview?.process_alive === true && previewTargetOf(preview) === 'web' ? 1200 : 5000;
    if (!document.hidden && !offline && !disposed) pollTimer = setTimeout(() => void poll(), pollDelay);
  }
}
// 子页面在这里绑定切换：清掉自己的当前数据；正打开本页时再拉取。
onProjectChange(project => {
  if (project?.key) void refreshPendingSettledTasks(project.key);
  detail = null;
  if (page === 'overview' && project?.valid) void loadProject();
});
onProjectChange(project => {
  preview = null;
  previewError = '';
  previewLoading = false;
  if (page === 'build' && project?.valid) void refreshPreview();
});
onProjectChange(project => {
  clearGitPullState();
  git = null;
  gitError = '';
  gitLoading = false;
  if (page === 'git' && project?.valid) void loadGit(false);
});
onProjectChange(() => {
  syncValidationPolling();
});
onProjectChange(() => {
  documentItems = [];
  documentSelected = '';
  documentRequest++;
  documentDirectoryRequest++;
});
${architecturePreviewScript}
${assetCheckScript}
${assetLibraryScript}
${projectAssetsScript}
${particleScript}
onProjectChange(() => {
  resetProjectAssetsState();
  document.querySelectorAll('dialog[data-project-key]').forEach(dialog => dialog.close());
});
document.addEventListener('DOMContentLoaded',async () => {
  window.addEventListener('beforeunload', protectUiEditorUnload);
  renderConnectionBadge();
  let makerMarkClicks = 0;
  let makerMarkTimer;
  $('maker-mark').addEventListener('click',() => {
    makerMarkClicks += 1;
    clearTimeout(makerMarkTimer);
    if (makerMarkClicks >= 3) {
      $('maker-mark').classList.add('maker-easter-egg');
      $('maker-mark').setAttribute('aria-label','制造工作台彩蛋已触发');
      makerMarkClicks = 0;
      return;
    }
    makerMarkTimer = setTimeout(() => { makerMarkClicks = 0; },1000);
  });
  window.addEventListener('message',event => {
    if (
      event.origin === location.origin &&
      event.data?.type === 'maker:open-canvas-template' &&
      event.source === stackFrame?.contentWindow
    ) {
      if (!selected || !currentProject()?.valid) {
        notify('请先在左侧选择或添加一个本地项目，再打开自由画布使用模板。', 'warning');
        navigate('projects');
        return;
      }
      pendingCanvasTemplateHint = {
        category: typeof event.data.category === 'string' ? event.data.category : '',
        q: typeof event.data.q === 'string' ? event.data.q : '',
      };
      closedCanvasFrames.delete(selected);
      if (page !== 'canvas') navigate('canvas');
      else renderCanvas();
      return;
    }
    for (const session of pluginSessions.values()) {
      if (!pluginMessageMatches(event,session)) continue;
      if (event.data.type === 'maker-console:plugin-ready') {
        clearTimeout(session.timer);
        pluginStatus(session,session.projectName,true);
      } else if (!session.element.hidden && !document.hidden) void sendActivity();
      break;
    }
  });
  const activity = event => { if (event.isTrusted) void sendActivity(); };
  document.addEventListener('pointerdown',activity,{passive:true});
  document.addEventListener('keydown',activity,{passive:true});
  document.addEventListener('wheel',activity,{passive:true});
  window.addEventListener('focus',() => { void sendActivity(false, true); void poll(); });
  window.addEventListener('pagehide',() => { if (!disposed) sendTabLeave(); dispose(); });
  window.addEventListener('pageshow',event => {
    if (!event.persisted && !disposed) return;
    offline = false;
    disposed = false;
    startWinterWatch();
    lastActivitySent = -Infinity;
    lastUserActivitySent = -Infinity;
    startActivityLease();
    void sendActivity(true, true);
    void poll();
  });
  const theme = $('theme');
  const syncThemeButtons = current => {
    document.querySelectorAll('.theme-option[data-theme-value]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.themeValue === current));
    });
  };
  document.querySelectorAll('.theme-option[data-theme-value]').forEach(btn => {
    const val = btn.dataset.themeValue;
    btn.prepend(icon(val === 'light' ? 'sun' : 'moon'));
    btn.addEventListener('click', () => {
      if (!window.MakerConsole.setTheme(val)) notify('无法保存主题设置');
      syncThemeButtons(window.MakerConsole.getTheme());
    });
  });
  theme.checked = window.MakerConsole.getTheme() === 'dark';
  syncThemeButtons(window.MakerConsole.getTheme());
  theme.addEventListener('change',() => {
    if (!window.MakerConsole.setTheme(theme.checked ? 'dark' : 'light')) notify('无法保存主题设置');
    syncThemeButtons(window.MakerConsole.getTheme());
  });
  window.MakerConsole.onThemeChange(nextTheme => {
    syncThemeButtons(nextTheme);
    pluginSessions.forEach(session => sendPluginTheme(session));
    if ($('fortune-frame').getAttribute('src')) {
      beginFortuneLoad(true);
    }
  });
  $('projects-button').append(icon('folder'));
  $('settings-button').append(icon('settings'));
  const sidebarToggle = $('sidebar-toggle');
  if (sidebarToggle) {
    sidebarToggle.append(icon('panelLeft'));
    const applySidebarCollapsed = collapsed => {
      document.body.classList.toggle('sidebar-collapsed', collapsed);
      sidebarToggle.setAttribute('aria-pressed', String(collapsed));
      sidebarToggle.title = collapsed ? '展开侧边栏' : '折叠侧边栏';
      sidebarToggle.setAttribute('aria-label', sidebarToggle.title);
    };
    try { applySidebarCollapsed(localStorage.getItem('maker-console-sidebar') === 'collapsed'); }
    catch (_) { applySidebarCollapsed(false); }
    sidebarToggle.addEventListener('click', () => {
      const collapsed = !document.body.classList.contains('sidebar-collapsed');
      applySidebarCollapsed(collapsed);
      try { localStorage.setItem('maker-console-sidebar', collapsed ? 'collapsed' : 'expanded'); } catch (_) {}
    });
  }
  document.querySelectorAll('nav [data-nav-icon]').forEach(b => {
    const name = b.dataset.navIcon;
    if (name && iconNodes[name]) b.prepend(icon(name));
  });
  const fortunePanel = $('fortune-panel');
  const fortuneFrame = $('fortune-frame');
  fortunePanel.classList.add('fortune-preload');
  fortunePanel.hidden = true;
  fortuneFrame.addEventListener('load',revealFortune);
  fortuneFrame.addEventListener('error',() => {
    fortuneReady = false;
    $('fortune-corner').hidden = true;
    fortunePanel.hidden = true;
  });
  beginFortuneLoad();
  bindFortuneHover($('fortune-toggle'));
  bindFortuneHover($('fortune-panel'));
  $('fortune-toggle').addEventListener('click',event => {
    event.stopPropagation();
    openFortune();
  });
  window.addEventListener('resize',() => {
    if (!$('fortune-panel').hidden) positionFortune();
    if (previewMenuOpen) positionPreviewMenu();
    if (page === 'git' && git) renderGit(true);
  });
  const stageScroll = document.querySelector?.('.stage-scroll');
  stageScroll?.addEventListener('scroll',() => {
    if (previewMenuOpen) positionPreviewMenu();
  },{passive:true});
  $('preview-mode-menu')?.addEventListener('click',event => event.stopPropagation());
  document.addEventListener('click', () => {
    closeGitPickerIfOpen();
    closePreviewMenu(true, false);
  });
  document.addEventListener('keydown',event => {
    if (event.key !== 'Escape') return;
    closeFortune();
    if (previewMenuOpen) {
      event.preventDefault();
      closePreviewMenu(true, false);
      return;
    }
    if (gitPickerOpen) {
      event.preventDefault();
      closeGitPickerIfOpen();
      return;
    }
    if (!consoleDialogOpen() && page === 'git' && gitDetailOpen) {
      event.preventDefault();
      closeGitDetailSheet();
    }
  });
  $('projects-button').addEventListener('click',() => navigate('projects'));
  $('settings-button').addEventListener('click',() => navigate('settings'));
  ['qrcode-confirm','selection-dialog','qrcode-result','git-pull-conflict'].forEach(id => {
    $(id)?.addEventListener?.('close',() => setTimeout(onConsoleDialogClosed, 0));
  });
  $('console-shutdown').addEventListener('click',() => void shutdownConsole());
  $('close-canvas').addEventListener('click',closeCurrentCanvas);
  $('project-picker').addEventListener('change',event => chooseProject(event.target.value));
  $('maker-version-picker').addEventListener('change',selectMakerVersion);
  $('dismiss').addEventListener('click',() => { $('feedback').hidden = true; });
  document.querySelectorAll('nav [data-page]').forEach(b => b.addEventListener('click',() => navigate(b.dataset.page)));
  document.querySelectorAll('[data-other-tab]').forEach(tab => {
    tab.addEventListener('click',() => {
      architecturePreview.suspend();
      otherTab = tab.dataset.otherTab;
      renderOther();
    });
    tab.addEventListener('keydown',event => {
      if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...document.querySelectorAll('[data-other-tab]')];
      const delta = ['ArrowUp','ArrowLeft'].includes(event.key) ? -1 : 1;
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : (tabs.indexOf(tab)+tabs.length+delta)%tabs.length;
      const target = tabs[index];
      target.click(); target.focus();
    });
  });
  window.addEventListener('popstate',() => {
    chooseProject(projectKeyFromQuery(new URLSearchParams(location.search)),false);
  });
  document.addEventListener('visibilitychange',() => {
    clearTimeout(pollTimer);
    syncValidationPolling();
    setMotionVisible(page === 'other' && otherTab === 'motion');
    if (!document.hidden) {
      void sendActivity();
      void poll();
      if (page === 'git' && !gitLoading && !gitPulling && !consoleDialogOpen() && currentProject()?.valid) {
        void loadGit(false);
      }
    }
  });
  render();
  startActivityLease();
  await sendActivity();
  await poll();
  void loadVersions();
  if (selected && !currentProject()) notify('所选项目未登记，请从本地项目列表选择。');
});
})();
`;
