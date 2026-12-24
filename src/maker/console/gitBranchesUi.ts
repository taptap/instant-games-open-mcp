/**
 * Beginner-friendly Git branch selector, collapsible "看图懂分支" overview,
 * dirty-worktree guard, and branch-switch confirmation with "不再提示".
 */
export const gitBranchesScript = String.raw`
const GIT_ACTIVE_DROPDOWN_DAYS = 14;
const GIT_SWITCH_SKIP_CONFIRM_KEY = 'maker-console-git-skip-switch-confirm';
const GIT_MAP_COLORS = [
  'var(--git-lane-0)',
  'var(--git-lane-1)',
  'var(--git-lane-2)',
  'var(--git-lane-3)',
  'var(--git-lane-4)',
  'var(--git-lane-5)',
  'var(--git-lane-6)',
  'var(--git-lane-7)',
];

let gitPickerOpen = false;
let gitBranchSearch = '';
let gitBranchGuard = null;
let gitMapExpanded = false;
let gitMapRangeDays = 30;
let gitMapHelpOpen = false;
let gitTreeFilter = 'all';
let gitHoveredBranch = '';

function closeGitPickerIfOpen() {
  if (!gitPickerOpen) return;
  gitPickerOpen = false;
  if (page === 'git') renderGit(true);
}

function formatBranchAgo(unixSec, iso) {
  const ts = Number.isFinite(unixSec) && unixSec > 0
    ? unixSec * 1000
    : (iso ? Date.parse(iso) : NaN);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return min + ' 分钟前';
  const hour = Math.floor(min / 60);
  if (hour < 24) return hour + ' 小时前';
  const days = Math.floor(hour / 24);
  return days + ' 天前';
}

function branchAgeDays(branch) {
  if (!branch?.lastCommitUnix) return 0;
  return Math.max(0, (Date.now() / 1000 - branch.lastCommitUnix) / 86400);
}

function sortGitBranches(branches) {
  return [...(branches || [])].sort((a, b) => {
    if (a.name === 'main' && b.name !== 'main') return -1;
    if (b.name === 'main' && a.name !== 'main') return 1;
    const diff = (b.lastCommitUnix || 0) - (a.lastCommitUnix || 0);
    if (diff !== 0) return diff;
    return String(a.name).localeCompare(String(b.name));
  });
}

function getDropdownBranchCatalog(branches, currentBranch) {
  const sorted = sortGitBranches(branches);
  const visible = [];
  let hiddenCount = 0;
  for (const b of sorted) {
    const keep = b.name === 'main' || b.name === currentBranch || branchAgeDays(b) <= GIT_ACTIVE_DROPDOWN_DAYS;
    if (keep) visible.push(b);
    else hiddenCount += 1;
  }
  return { visible, hiddenCount };
}

function getOverviewBranchList(branches, currentBranch, rangeDays) {
  const sorted = sortGitBranches(branches);
  const list = sorted.filter(b =>
    b.name === 'main' || b.name === currentBranch || branchAgeDays(b) <= rangeDays
  );
  return list.slice(0, 8);
}

function branchLaneIndex(name, orderedBranches) {
  if (name === 'main') return 0;
  const nonMain = orderedBranches.filter(b => b.name !== 'main');
  const idx = nonMain.findIndex(b => b.name === name);
  return idx >= 0 ? (idx % (GIT_MAP_COLORS.length - 1)) + 1 : 1;
}

function branchColorOf(name, orderedBranches) {
  return GIT_MAP_COLORS[branchLaneIndex(name, orderedBranches) % GIT_MAP_COLORS.length];
}

/**
 * Attribute loaded commits to branches cleanly: walk main first-parent chain first,
 * then walk each other branch from its tip until hitting main or a claimed commit.
 */
function buildBranchCommitMap(rawCommits, branches, currentBranch) {
  const byHash = new Map();
  for (const c of rawCommits || []) byHash.set(c.hash, c);
  const ordered = sortGitBranches(branches);
  const ownerByHash = new Map();
  const commitsByBranch = new Map();
  const baseByBranch = new Map();
  const tipByBranch = new Map();

  for (const b of ordered) {
    const tipHash = b.local || b.remote || '';
    if (tipHash) tipByBranch.set(b.name, tipHash);
    commitsByBranch.set(b.name, []);
  }

  const walkOrder = [];
  const mainBranch = ordered.find(b => b.name === 'main');
  if (mainBranch) walkOrder.push(mainBranch);
  const curBranch = ordered.find(b => b.name === currentBranch && b.name !== 'main');
  if (curBranch) walkOrder.push(curBranch);
  for (const b of ordered) {
    if (b.name !== 'main' && b.name !== currentBranch) walkOrder.push(b);
  }

  for (const b of walkOrder) {
    const start = b.local || b.remote;
    if (!start || !byHash.has(start)) continue;
    const chain = [];
    const seen = new Set();
    let cursor = start;
    while (cursor && byHash.has(cursor) && !seen.has(cursor)) {
      seen.add(cursor);
      const existingOwner = ownerByHash.get(cursor);
      if (existingOwner && existingOwner !== b.name) {
        if (!baseByBranch.has(b.name)) baseByBranch.set(b.name, cursor);
        break;
      }
      ownerByHash.set(cursor, b.name);
      chain.push(byHash.get(cursor));
      cursor = byHash.get(cursor).parents?.[0] || '';
    }
    commitsByBranch.set(b.name, chain);
  }

  for (const c of rawCommits || []) {
    if (!ownerByHash.has(c.hash)) {
      ownerByHash.set(c.hash, mainBranch ? 'main' : (currentBranch || 'main'));
    }
  }

  return { ordered, ownerByHash, commitsByBranch, baseByBranch, tipByBranch };
}

function buildDirtyAiPrompt(branch, changes) {
  const list = (changes || []).slice(0, 20).map(item => '- ' + item.status + ' ' + item.path).join('\n');
  return '请帮我检查当前分支 ' + (branch || '当前分支') + ' 的 ' + (changes?.length || 0) +
    ' 个未提交改动，按中文提交规范（简洁标题 + 空行 + 详细正文）提交到本地仓库，完成后告诉我。\n\n涉及文件：\n' + list;
}

async function requestBranchSwitch(targetName) {
  gitPickerOpen = false;
  if (!git || !targetName || targetName === git.branch || gitPulling || gitLoading) {
    renderGit(true);
    return;
  }
  const key = selected, epoch = selectionEpoch;
  const branch = git.branch, head = git.head;
  const tip = (git.branches || []).find(b => b.name === targetName);
  const targetHead = tip?.local || tip?.remote;
  if (!tip || !targetHead) {
    notify('目标分支信息已过期，正在刷新本地历史…', 'info');
    void loadGit(false);
    return;
  }
  if (git.changes?.length) {
    gitBranchGuard = { target: targetName, stay: branch };
    renderGit(true);
    return;
  }
  gitBranchGuard = null;
  const isMain = targetName === 'main';
  const result = await openConsoleDialog({
    mode: 'confirm',
    title: '切换工作分支？',
    message: isMain
      ? '将本地工作区从「' + branch + '」切换到线上分支「main」。\n原分支与所有提交都会安全保留，不会丢失；远端构建固定读取 main 分支。'
      : '将本地工作区从「' + branch + '」切换到「' + targetName + '」。\n原分支与所有提交都会安全保留，不会丢失；远端构建仍只读取 main 分支。',
    confirmText: '确认切换',
    cancelText: '取消',
    dontAskAgain: {
      label: '不再提示',
      storageKey: GIT_SWITCH_SKIP_CONFIRM_KEY,
    },
  });
  if (!result.confirmed || !selectionMatches(key, epoch)) return;
  await runBranchSwitch(key, epoch, {
    action: 'switch',
    branch,
    head,
    target: targetName,
    targetHead,
  });
}

async function runBranchSwitch(key, epoch, body) {
  if (gitPulling || gitLoading) return;
  const request = ++gitPullRequest;
  gitPulling = true; gitPull = null; gitError = ''; gitBranchGuard = null;
  renderGit(true);
  try {
    const res = await api(projectPath(key, '/git/branch'), { method: 'POST', body, timeoutMs: 150000 });
    if (selectionMatches(key, epoch)) {
      const msg = body.target === 'main'
        ? '已切换到 main（线上分支），原分支进度已完整保留。'
        : (res.message || ('已切换到工作分支 ' + body.target + '，远端构建仍只读取 main。'));
      gitPull = { outcome: 'updated', message: msg };
      notify(msg, 'success');
    }
  } catch (error) {
    if (selectionMatches(key, epoch)) {
      gitPull = { outcome: 'blocked', message: error.message };
    }
  } finally {
    if (selectionMatches(key, epoch) && request === gitPullRequest) {
      gitPulling = false;
      selectedCommitHash = '';
      gitDetailOpen = false;
      await loadGit(false);
      void loadProject({ preview: false });
    }
  }
}

function renderGitHeaderCard() {
  const card = node('header', undefined, 'git-header-card');
  const left = node('div', undefined, 'git-header-left');
  const titleEl = node('h1', 'Git 分支管理', 'git-page-title');
  left.append(titleEl);

  const branches = git.branches || [];
  const current = git.branch || '';
  const dirty = Boolean(git.changes?.length);
  const busy = gitPulling || gitLoading;

  if (current) {
    const pickerWrap = node('div', undefined, 'git-picker-wrap');
    const trigger = node('button', undefined, 'git-picker-trigger');
    trigger.type = 'button';
    trigger.disabled = busy;
    trigger.setAttribute('aria-expanded', String(gitPickerOpen));
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.append(icon('gitBranch'));
    trigger.append(node('span', current, 'git-picker-name mono'));
    if (current === 'main') trigger.append(node('span', '线上', 'git-pill-tag is-live'));
    trigger.append(node('span', '当前工作区', 'git-pill-tag is-current'));
    trigger.append(node('span', '▾', 'git-picker-caret'));
    trigger.addEventListener('click', e => {
      e.stopPropagation();
      gitPickerOpen = !gitPickerOpen;
      if (gitPickerOpen) gitBranchSearch = '';
      renderGit(true);
      if (gitPickerOpen) {
        setTimeout(() => $('git-branch-search')?.focus?.(), 20);
      }
    });
    pickerWrap.append(trigger);

    if (gitPickerOpen) {
      const popover = node('div', undefined, 'git-picker-popover');
      popover.setAttribute('role', 'listbox');
      popover.addEventListener('click', e => e.stopPropagation());

      const searchBox = node('div', undefined, 'git-picker-search-box');
      const searchInput = node('input', undefined, 'git-picker-search');
      searchInput.id = 'git-branch-search';
      searchInput.type = 'text';
      searchInput.placeholder = '按分支名或版本号筛选…';
      searchInput.value = gitBranchSearch;
      searchInput.addEventListener('input', e => {
        gitBranchSearch = e.target.value;
        populateBranchPopoverList(listEl, branches, current);
      });
      searchBox.append(searchInput);

      const listEl = node('div', undefined, 'git-picker-list');
      const catalog = populateBranchPopoverList(listEl, branches, current);

      const foot = node('div', undefined, 'git-picker-foot');
      foot.textContent =
        'main 固定首位；其余按近 14 天活跃排序' +
        (catalog.hiddenCount ? '（已自动隐藏 ' + catalog.hiddenCount + ' 条超 14 天未活跃分支）' : '') +
        '。新建分支与提交请交给本地 AI。';

      popover.append(searchBox, listEl, foot);
      pickerWrap.append(popover);
    }
    left.append(pickerWrap);
  } else {
    left.append(node('span', git.head ? '分离 HEAD 状态' : '尚无提交记录', 'git-pill-tag is-warn'));
  }

  const right = node('div', undefined, 'git-header-right');
  const liveTag = node('span', '线上 main', 'git-pill-tag is-live');
  liveTag.title = '远端构建固定读取 main 分支';
  const wsTag = node('span', dirty ? git.changes.length + ' 个未提交改动' : '工作区干净', 'git-pill-tag ' + (dirty ? 'is-warn' : 'is-clean'));
  const refreshBtn = button('刷新', () => void loadGit(false), { icon: 'refresh', disabled: busy, className: 'git-util-btn' });
  const pullBtn = button(gitPulling ? '处理中' : '拉取远端', () => void pullGit(), { disabled: busy, className: 'git-util-btn' });
  right.append(liveTag, wsTag, refreshBtn, pullBtn);

  card.append(left, right);
  return card;
}

function populateBranchPopoverList(listEl, branches, current) {
  const catalog = getDropdownBranchCatalog(branches, current);
  const q = gitBranchSearch.trim().toLowerCase();
  const filtered = catalog.visible.filter(b => b.name.toLowerCase().includes(q));
  listEl.replaceChildren();
  if (!filtered.length) {
    listEl.append(node('div', '未找到匹配的近 14 天活跃分支', 'git-picker-empty'));
    return catalog;
  }
  filtered.forEach((b, idx) => {
    const active = b.name === current;
    const opt = node('button', undefined, 'git-picker-opt' + (active ? ' is-active' : ''));
    opt.type = 'button';
    const left = node('span', undefined, 'git-picker-opt-left');
    left.append(node('span', active ? '✓' : '', 'git-picker-check'));
    left.append(node('span', b.name, 'mono git-picker-opt-name'));
    if (b.name === 'main') left.append(node('span', '线上', 'git-pill-tag is-live'));
    if (!b.local && b.remote) left.append(node('span', '远端', 'git-pill-tag is-current'));
    const right = node('span', formatBranchAgo(b.lastCommitUnix, b.lastCommitAt), 'git-picker-opt-time');
    opt.append(left, right);
    opt.addEventListener('click', () => void requestBranchSwitch(b.name));
    listEl.append(opt);
    if (b.name === 'main' && idx < filtered.length - 1) {
      listEl.append(node('div', undefined, 'git-picker-divider'));
    }
  });
  return catalog;
}

function renderGitDirtyGuardCard() {
  if (!gitBranchGuard || !git.changes?.length) return null;
  const card = node('section', undefined, 'git-guard-card');
  card.setAttribute('role', 'alert');

  const head = node('div', undefined, 'git-guard-head');
  head.append(node('strong', '当前仍在 ' + gitBranchGuard.stay + '，暂无法切换到 ' + gitBranchGuard.target));
  const closeBtn = button('×', () => { gitBranchGuard = null; renderGit(true); }, { className: 'dialog-close-icon' });
  closeBtn.setAttribute('aria-label', '关闭提醒');
  head.append(closeBtn);

  const desc = node('p', '工作区有 ' + git.changes.length + ' 个未提交文件。为避免改动混入目标分支，已保持在当前分支：');
  const fileBox = node('div', undefined, 'git-guard-files');
  const shown = git.changes.slice(0, 8);
  shown.forEach(item => {
    const row = node('div', undefined, 'git-guard-file-row');
    const st = String(item.status || 'M').trim().slice(0, 1).toUpperCase() || 'M';
    const badge = node('span', st, 'git-status-badge is-' + st.toLowerCase());
    const pathEl = node('span', item.path, 'mono git-guard-file-path');
    row.append(badge, pathEl);
    fileBox.append(row);
  });
  if (git.changes.length > shown.length) {
    fileBox.append(node('div', '其余 ' + (git.changes.length - shown.length) + ' 个文件省略显示', 'git-guard-file-more'));
  }

  const foot = node('div', undefined, 'git-guard-foot');
  const dirtyPrompt = buildDirtyAiPrompt(gitBranchGuard.stay, git.changes);
  foot.append(node('span', '本页不执行提交。请让本地 AI 处理完这些改动，工作区变干净后即可切换。'));
  const copyBtn = button('复制提示给本地 AI', async () => {
    try {
      await navigator.clipboard.writeText(dirtyPrompt);
      copyBtn.textContent = '已复制，可发给本地 AI ✓';
      announce('已复制提示词');
    } catch (_) {
      notify('无法访问剪贴板，请直接让本地 AI 提交当前改动。');
    }
  }, { className: 'git-guard-copy' });
  const guardActions = node('div', undefined, 'actions');
  const guardStatus = node('p', '', 'build-error-bridge-status');
  guardStatus.hidden = true;
  appendAgentPromptControls(guardActions, {
    projectKey: selected,
    stateKey: 'git_dirty:' + selected + ':' + stablePromptDigest(dirtyPrompt),
    requestPrefix: 'git_prompt',
    action: 'git_prompt',
    body: { prompt: dirtyPrompt, title: '未提交改动处理' },
    copyButton: copyBtn,
    statusEl: guardStatus,
    sendingMessage: title => '正在将未提交改动提示发送到 ' + title + '…',
    sentMessage: title => '已发送到 ' + title + '，请回到对话确认处理进度。',
    notifySent: title => '已将未提交改动处理提示发送到 ' + title + '。',
    rejectedFallback: '发送被拒绝，可直接复制提示词。',
  });
  foot.append(guardActions);

  card.append(head, desc, fileBox, foot, guardStatus);
  return card;
}

function renderCollapsibleBranchMap(branchData) {
  const overview = getOverviewBranchList(git.branches || [], git.branch, gitMapRangeDays);
  const rangeLabel = gitMapRangeDays === 60 ? '近 2 个月' : '近 1 个月';
  const card = node('section', undefined, 'git-map-card' + (gitMapExpanded ? ' is-expanded' : ''));
  card.setAttribute('aria-label', '看图懂分支');

  const head = node('div', undefined, 'git-section-head git-map-head');
  head.setAttribute('role', 'button');
  head.tabIndex = 0;
  head.setAttribute('aria-expanded', String(gitMapExpanded));

  const titleGroup = node('div', undefined, 'git-section-title-group');
  const headingEl = node('h2', undefined, 'git-section-title');
  headingEl.append(icon('compass'), node('span', '看图懂分支'));
  const summary = node(
    'span',
    gitMapExpanded
      ? '已展开 ' + rangeLabel + ' ' + overview.length + ' 条分支全景图，点击分支标签可直接切换'
      : '点击标题展开近期分支全景图（当前在 ' + (git.branch || '分离 HEAD') + ' · ' + rangeLabel + ' ' + overview.length + ' 条分支）',
    'git-section-sub'
  );
  titleGroup.append(headingEl, summary);

  const right = node('div', undefined, 'git-map-head-right');
  const controls = node('div', undefined, 'git-map-controls');
  controls.addEventListener('click', e => e.stopPropagation());

  const seg = node('div', undefined, 'git-seg-group');
  [30, 60].forEach(days => {
    const count = getOverviewBranchList(git.branches || [], git.branch, days).length;
    const btn = node('button', (days === 30 ? '近 1 个月' : '近 2 个月') + ' (' + count + ')', 'git-seg-btn' + (gitMapRangeDays === days ? ' is-active' : ''));
    btn.type = 'button';
    btn.addEventListener('click', () => {
      gitMapRangeDays = days;
      renderGit(true);
    });
    seg.append(btn);
  });
  const helpBtn = node('button', '? 怎么看懂', 'git-help-btn' + (gitMapHelpOpen ? ' is-active' : ''));
  helpBtn.type = 'button';
  helpBtn.addEventListener('click', () => {
    gitMapHelpOpen = !gitMapHelpOpen;
    renderGit(true);
  });
  controls.append(seg, helpBtn);

  const toggleInd = node('span', undefined, 'git-map-toggle-ind');
  toggleInd.append(node('span', gitMapExpanded ? '收起图解' : '展开图解'), node('span', '▾', 'git-map-chevron'));

  right.append(controls, toggleInd);
  head.append(titleGroup, right);

  const toggle = () => { gitMapExpanded = !gitMapExpanded; renderGit(true); };
  head.addEventListener('click', toggle);
  head.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
  });
  card.append(head);

  if (gitMapExpanded) {
    const body = node('div', undefined, 'git-map-body');
    if (gitMapHelpOpen) {
      const tipBox = node('div', undefined, 'git-beginner-tips');
      [
        ['1. 绿线 main = 线上版本', '远端构建发布固定读取 main，线上问题修复也在这里进行。'],
        ['2. 其他轨道 = 独立开发线', '可按版本号、功能模块或中文自定义命名，各分支互不干扰。'],
        ['3. 切分支 = 移动「当前工作区」', '切换不会删除原分支记录，所有已提交进度都会安全保留。'],
      ].forEach(([t, d]) => {
        const item = node('div', undefined, 'git-tip-item');
        item.append(node('strong', t), node('span', d));
        tipBox.append(item);
      });
      body.append(tipBox);
    }

    const canvasWrap = node('div', undefined, 'git-map-canvas-wrap');
    canvasWrap.append(buildOverviewSvg(overview, branchData));
    body.append(canvasWrap);

    const caption = node('div', undefined, 'git-map-caption');
    const curCommits = (branchData.commitsByBranch.get(git.branch) || []).length;
    const capText = git.changes?.length
      ? '当前工作区在 ' + (git.branch || '未知分支') + ' 且有 ' + git.changes.length + ' 个未提交改动；请先让本地 AI 提交后再切换分支。'
      : git.branch === 'main'
        ? '你当前在线上分支 main。远端构建会读取此分支，其他开发分支的记录均完整保留。'
        : '你当前在 ' + (git.branch || '分离 HEAD') + (curCommits ? '（近 50 条历史中含 ' + curCommits + ' 次提交）' : '') + '。上方 main（线上）保持独立不受影响。';
    caption.append(node('span', capText, 'git-map-caption-text'), node('span', '悬停分支可高亮下方对应提交；点击分支标签即可切换', 'git-map-caption-hint'));
    body.append(caption);
    card.append(body);
  }
  return card;
}

function buildOverviewSvg(overview, branchData) {
  const rowGap = 54;
  const topY = 62;
  const rows = Math.max(1, overview.length);
  const totalH = topY + (rows - 1) * rowGap + 38;
  const mainCommits = [...(branchData.commitsByBranch.get('main') || [])].reverse();
  const mainShown = mainCommits.length > 3
    ? [mainCommits[0], mainCommits[mainCommits.length - 2], mainCommits[mainCommits.length - 1]]
    : (mainCommits.length ? mainCommits : [{ hash: git.head || 'main', placeholder: true }]);
  const mainXs = mainShown.length === 1 ? [260] : mainShown.length === 2 ? [160, 380] : [135, 290, 445];
  const mainPosByHash = new Map();
  mainShown.forEach((c, idx) => mainPosByHash.set(c.hash, mainXs[idx]));
  const mainTipX = mainXs[mainXs.length - 1];

  let maxRight = mainTipX + 150;
  const branchLayouts = [];
  const others = overview.filter(b => b.name !== 'main');
  others.forEach((b, idx) => {
    const rowY = topY + (idx + 1) * rowGap;
    const bCommits = [...(branchData.commitsByBranch.get(b.name) || [])].reverse();
    const baseHash = branchData.baseByBranch.get(b.name);
    const baseX = mainPosByHash.get(baseHash) || mainXs[Math.min(1, mainXs.length - 1)];
    const shown = bCommits.length > 3
      ? [bCommits[0], bCommits[bCommits.length - 1]]
      : (bCommits.length ? bCommits : [{ hash: b.local || b.remote || b.name, placeholder: true }]);
    const collapsedMid = bCommits.length > 3;
    const firstX = baseX + 68;
    const stepX = collapsedMid ? 84 : 62;
    const tipX = firstX + Math.max(0, shown.length - 1) * stepX;
    const pillX = tipX + 20;
    const displayName = b.name.length > 22 ? b.name.slice(0, 21) + '…' : b.name;
    const countLabel = bCommits.length ? (bCommits.length + '提交') : (b.local ? '本地' : '远端');
    const pillW = Math.min(220, Math.max(114, displayName.length * 7.8 + 56));
    maxRight = Math.max(maxRight, pillX + pillW + 18);
    branchLayouts.push({ b, rowY, baseX, firstX, stepX, tipX, shown, collapsedMid, pillX, pillW, displayName, countLabel, color: branchColorOf(b.name, branchData.ordered) });
  });

  const viewW = Math.max(800, Math.ceil(maxRight));
  const svg = svgNode('svg', { viewBox: '0 0 ' + viewW + ' ' + totalH, class: 'git-map-svg', role: 'img', 'aria-label': '近期分支全景图' });
  svg.style.height = totalH + 'px';

  const mainLabel = svgNode('text', { x: 14, y: topY + 4, class: 'git-map-rail-label is-live' });
  mainLabel.textContent = '线上轨道';
  svg.append(mainLabel);

  if (mainXs.length > 1) {
    svg.append(svgNode('line', {
      x1: mainXs[0], y1: topY, x2: mainTipX, y2: topY,
      stroke: 'var(--git-lane-0)', 'stroke-width': 3, 'stroke-opacity': 0.82,
    }));
  }
  if (mainCommits.length > 3) {
    const midDots = svgNode('text', { x: (mainXs[0] + mainXs[1]) / 2, y: topY - 8, 'text-anchor': 'middle', class: 'git-map-ellipsis' });
    midDots.textContent = '···';
    svg.append(midDots);
  }

  let headPos = { x: mainTipX, y: topY };
  mainShown.forEach((c, idx) => {
    const isTip = idx === mainShown.length - 1;
    const g = svgNode('g', { class: 'git-map-node' });
    g.append(svgNode('circle', {
      cx: mainXs[idx], cy: topY, r: isTip ? 12 : 9.5,
      fill: 'var(--git-node-bg)', stroke: 'var(--git-lane-0)', 'stroke-width': isTip ? 3 : 2.4,
    }));
    const lbl = svgNode('text', { x: mainXs[idx], y: topY + 3.5, 'text-anchor': 'middle', class: 'git-map-node-code' });
    lbl.textContent = c.placeholder ? 'M' : String(c.hash).slice(0, 3);
    g.append(lbl);
    g.addEventListener('click', () => void requestBranchSwitch('main'));
    svg.append(g);
  });

  const hasMain = overview.some(b => b.name === 'main');
  if (hasMain) {
    const mg = svgNode('g', { class: 'git-map-pill' });
    const px = mainTipX + 22;
    mg.append(svgNode('rect', { x: px, y: topY - 14, width: 112, height: 28, rx: 8, class: 'git-map-pill-bg is-live' }));
    const mt = svgNode('text', { x: px + 11, y: topY + 4, class: 'git-map-pill-name is-live' });
    mt.textContent = 'main';
    mg.append(mt);
    mg.append(svgNode('rect', { x: px + 56, y: topY - 9, width: 44, height: 18, rx: 9, fill: 'var(--git-lane-0)' }));
    const liveBadge = svgNode('text', { x: px + 78, y: topY + 3.5, 'text-anchor': 'middle', class: 'git-map-live-badge' });
    liveBadge.textContent = '线上';
    mg.append(liveBadge);
    mg.addEventListener('click', () => void requestBranchSwitch('main'));
    mg.addEventListener('mouseenter', () => setHoveredBranch('main'));
    mg.addEventListener('mouseleave', () => setHoveredBranch(''));
    svg.append(mg);
  }

  branchLayouts.forEach((item, idx) => {
    const { b, rowY, baseX, firstX, stepX, tipX, shown, collapsedMid, pillX, pillW, displayName, countLabel, color } = item;
    if (idx === 0) {
      const rl = svgNode('text', { x: 14, y: rowY + 4, class: 'git-map-rail-label' });
      rl.textContent = '其他分支';
      svg.append(rl);
    }
    const d = 'M ' + baseX + ' ' + (topY + 10) +
      ' C ' + (baseX + 30) + ' ' + (topY + 10) + ', ' + (baseX + 36) + ' ' + rowY + ', ' + firstX + ' ' + rowY +
      ' L ' + tipX + ' ' + rowY;
    svg.append(svgNode('path', {
      d, fill: 'none', stroke: color,
      'stroke-width': b.name === git.branch ? 2.8 : 2.1,
      'stroke-opacity': b.name === git.branch ? 0.95 : 0.72,
    }));
    if (collapsedMid) {
      const ell = svgNode('text', { x: (firstX + tipX) / 2, y: rowY - 7, 'text-anchor': 'middle', class: 'git-map-ellipsis' });
      ell.textContent = '···';
      svg.append(ell);
    }
    shown.forEach((c, cIdx) => {
      const cx = firstX + cIdx * stepX;
      const isTip = cIdx === shown.length - 1;
      const ng = svgNode('g', { class: 'git-map-node' });
      ng.append(svgNode('circle', {
        cx, cy: rowY, r: isTip ? 11.5 : 9,
        fill: 'var(--git-node-bg)', stroke: color, 'stroke-width': isTip ? 2.8 : 2.2,
      }));
      const lbl = svgNode('text', { x: cx, y: rowY + 3.5, 'text-anchor': 'middle', class: 'git-map-node-code' });
      lbl.textContent = c.placeholder ? '•' : String(c.hash).slice(0, 3);
      ng.append(lbl);
      ng.addEventListener('click', () => void requestBranchSwitch(b.name));
      svg.append(ng);
    });

    const pg = svgNode('g', { class: 'git-map-pill' });
    pg.append(svgNode('rect', {
      x: pillX, y: rowY - 14, width: pillW, height: 28, rx: 8,
      class: 'git-map-pill-bg', stroke: color, 'stroke-width': b.name === git.branch ? 1.6 : 1.15,
    }));
    const pt = svgNode('text', { x: pillX + 10, y: rowY + 4, class: 'git-map-pill-name', fill: color });
    pt.textContent = displayName;
    const pc = svgNode('text', { x: pillX + pillW - 9, y: rowY + 3.5, 'text-anchor': 'end', class: 'git-map-pill-count' });
    pc.textContent = countLabel;
    pg.append(pt, pc);
    pg.addEventListener('click', () => void requestBranchSwitch(b.name));
    pg.addEventListener('mouseenter', () => setHoveredBranch(b.name));
    pg.addEventListener('mouseleave', () => setHoveredBranch(''));
    svg.append(pg);

    if (b.name === git.branch) headPos = { x: tipX, y: rowY };
  });

  if (git.branch) {
    const dirty = Boolean(git.changes?.length);
    const ptrW = dirty ? 114 : 102;
    const pg = svgNode('g', { transform: 'translate(' + headPos.x + ',' + headPos.y + ')' });
    pg.append(svgNode('rect', {
      x: -ptrW / 2, y: -40, width: ptrW, height: 22, rx: 11,
      class: 'git-map-head-bg' + (dirty ? ' is-dirty' : ''),
    }));
    pg.append(svgNode('polygon', {
      points: '-5,-18 5,-18 0,-12',
      class: 'git-map-head-bg' + (dirty ? ' is-dirty' : ''),
    }));
    const txt = svgNode('text', { x: 0, y: -25.5, 'text-anchor': 'middle', class: 'git-map-head-txt' });
    txt.textContent = dirty ? '有未提交改动' : '★ 当前工作区';
    pg.append(txt);
    svg.append(pg);
  }

  return svg;
}

function setHoveredBranch(name) {
  gitHoveredBranch = name;
  $('view')?.querySelectorAll?.('.git-balloon-card')?.forEach?.(card => {
    card.classList.toggle('is-dimmed', Boolean(name && card.dataset.branch !== name));
  });
}

function renderWorkingTreeCard(wtEntries) {
  if (!wtEntries.length) return null;
  const wrap = node('div', undefined, 'git-wt-perch');
  const stem = node('div', undefined, 'git-wt-stem');
  stem.append(node('div', undefined, 'git-wt-dot'), node('div', undefined, 'git-wt-dash'));

  const card = node('div', undefined, 'git-wt-card' + (gitBranchGuard ? ' is-highlighted' : ''));
  const head = node('div', undefined, 'git-wt-card-head');
  head.append(
    node('strong', '本地工作区 · ' + wtEntries.length + ' 个未提交改动'),
    node('span', '位于 ' + (git.branch || '当前分支') + ' 之上 · 本地 AI 提交后自动更新', 'muted')
  );
  const chips = node('div', undefined, 'git-wt-chips');
  wtEntries.slice(0, 10).forEach(entry => {
    const chip = node('span', undefined, 'git-wt-chip mono');
    const st = String(entry.code || 'M').slice(0, 1).toUpperCase();
    chip.append(node('span', st, 'git-status-badge is-' + st.toLowerCase()), node('span', entry.path));
    chips.append(chip);
  });
  if (wtEntries.length > 10) {
    chips.append(node('span', '+ 其余 ' + (wtEntries.length - 10) + ' 个文件', 'git-wt-chip muted'));
  }
  card.append(head, chips);
  wrap.append(stem, card);
  return wrap;
}
`;
