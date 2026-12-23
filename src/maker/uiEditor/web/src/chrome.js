// chrome.js
// 用途：Web 对齐的统一工作台壳层（单层顶栏、左侧图层/资产双 Tab、画布悬浮竖条与视图胶囊）。
// 若外部宿主（如 Web 现网旧壳）已自行构建 .web-view-controls，则自动退让避免重复包装。
(function (root) {
  'use strict';

  var host = root.UrhoxHost;
  var hostLayout = (host && host.layout) || {};
  var rendering = typeof location !== 'undefined' && new URLSearchParams(location.search).has('render');
  var shouldActivate =
    !rendering &&
    !document.querySelector('.web-view-controls') &&
    (!host || hostLayout.unifiedChrome === true);

  if (!shouldActivate) {
    root.UrhoxChrome = { active: false };
    return;
  }

  var docEl = document.documentElement;
  docEl.classList.add('ui-unified');

  var SVG_OPEN =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var ICONS = {
    chevronDown: SVG_OPEN + '<path d="m6 9 6 6 6-6"/></svg>',
    ellipsis:
      SVG_OPEN +
      '<circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/><circle cx="5" cy="12" r="1.2" fill="currentColor"/></svg>',
    undo:
      SVG_OPEN + '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>',
    redo:
      SVG_OPEN + '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/></svg>',
    trash:
      SVG_OPEN +
      '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>',
    refresh:
      SVG_OPEN +
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>',
    panelLeftClose:
      SVG_OPEN + '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/></svg>',
    panelLeftOpen:
      SVG_OPEN + '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/></svg>',
    panelRightClose:
      SVG_OPEN + '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/><path d="m8 9 3 3-3 3"/></svg>',
    panelRightOpen:
      SVG_OPEN + '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/><path d="m10 15-3-3 3-3"/></svg>',
    grip:
      SVG_OPEN +
      '<circle cx="12" cy="9" r="1" fill="currentColor"/><circle cx="19" cy="9" r="1" fill="currentColor"/><circle cx="5" cy="9" r="1" fill="currentColor"/><circle cx="12" cy="15" r="1" fill="currentColor"/><circle cx="19" cy="15" r="1" fill="currentColor"/><circle cx="5" cy="15" r="1" fill="currentColor"/></svg>',
    plus: SVG_OPEN + '<path d="M5 12h14"/><path d="M12 5v14"/></svg>',
    alignLeft:
      SVG_OPEN +
      '<rect width="12" height="5" x="6" y="4" rx="1.5"/><rect width="8" height="5" x="6" y="15" rx="1.5"/><path d="M3 2v20"/></svg>',
    alignHCenter:
      SVG_OPEN +
      '<rect width="14" height="5" x="5" y="4" rx="1.5"/><rect width="9" height="5" x="7.5" y="15" rx="1.5"/><path d="M12 2v2"/><path d="M12 9v6"/><path d="M12 20v2"/></svg>',
    alignRight:
      SVG_OPEN +
      '<rect width="12" height="5" x="6" y="4" rx="1.5"/><rect width="8" height="5" x="10" y="15" rx="1.5"/><path d="M21 2v20"/></svg>',
    alignTop:
      SVG_OPEN +
      '<rect width="5" height="12" x="4" y="6" rx="1.5"/><rect width="5" height="8" x="15" y="6" rx="1.5"/><path d="M2 3h20"/></svg>',
    alignVCenter:
      SVG_OPEN +
      '<rect width="5" height="14" x="4" y="5" rx="1.5"/><rect width="5" height="9" x="15" y="7.5" rx="1.5"/><path d="M2 12h2"/><path d="M9 12h6"/><path d="M20 12h2"/></svg>',
    alignBottom:
      SVG_OPEN +
      '<rect width="5" height="12" x="4" y="6" rx="1.5"/><rect width="5" height="8" x="15" y="10" rx="1.5"/><path d="M2 21h20"/></svg>',
    distX:
      SVG_OPEN + '<path d="M12 3v18"/><path d="m8 8-4 4 4 4"/><path d="m16 16 4-4-4-4"/></svg>',
    distY:
      SVG_OPEN + '<path d="M3 12h18"/><path d="m8 8 4-4 4 4"/><path d="m16 16-4 4-4-4"/></svg>',
    group:
      SVG_OPEN +
      '<path d="M3 7V5c0-1.1.9-2 2-2h2"/><path d="M17 3h2c1.1 0 2 .9 2 2v2"/><path d="M21 17v2c0 1.1-.9 2-2 2h-2"/><path d="M7 21H5c-1.1 0-2-.9-2-2v-2"/><rect width="7" height="5" x="7" y="7" rx="1"/><rect width="7" height="5" x="10" y="12" rx="1"/></svg>',
    ungroup:
      SVG_OPEN +
      '<rect width="8" height="6" x="5" y="4" rx="1"/><rect width="8" height="6" x="11" y="14" rx="1"/></svg>',
    screen:
      SVG_OPEN + '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/></svg>',
    portrait: SVG_OPEN + '<rect width="12" height="20" x="6" y="2" rx="2"/></svg>',
    landscape: SVG_OPEN + '<rect width="20" height="12" x="2" y="6" rx="2"/></svg>',
    fit:
      SVG_OPEN +
      '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="2.2"/></svg>',
    ruler:
      SVG_OPEN +
      '<rect width="18" height="8" x="3" y="8" rx="1.5"/><path d="M7 8v3"/><path d="M10.5 8v2"/><path d="M14 8v3"/><path d="M17.5 8v2"/></svg>',
    list:
      SVG_OPEN +
      '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/></svg>',
    grid:
      SVG_OPEN +
      '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>',
  };

  // Focus rings only after keyboard navigation.
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Tab') docEl.classList.add('ui-keyboard');
  });
  document.addEventListener(
    'pointerdown',
    function () {
      docEl.classList.remove('ui-keyboard');
    },
    true
  );

  function installPopover(wrap, button, menu, initialFocus, alignRight) {
    if (menu.parentElement !== document.body) document.body.appendChild(menu);
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    function close(restore) {
      if (menu.hidden) return;
      menu.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (restore) button.focus();
    }
    function open() {
      if (menu.parentElement !== document.body) document.body.appendChild(menu);
      menu.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      var box = button.getBoundingClientRect();
      var menuW = menu.offsetWidth || 180;
      var left = alignRight ? box.right - menuW : box.left;
      menu.style.left = Math.max(8, Math.min(left, window.innerWidth - menuW - 8)) + 'px';
      menu.style.top = Math.min(box.bottom + 6, window.innerHeight - (menu.offsetHeight || 120) - 8) + 'px';
      var focus = initialFocus || menu.querySelector('button:not(:disabled)');
      if (focus) focus.focus();
    }
    button.addEventListener('click', function () {
      if (menu.hidden) open();
      else close(false);
    });
    document.addEventListener(
      'pointerdown',
      function (event) {
        if (!wrap.contains(event.target) && !menu.contains(event.target)) close(false);
      },
      true
    );
    document.addEventListener(
      'keydown',
      function (event) {
        if (menu.hidden) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          close(true);
        }
      },
      true
    );
    window.addEventListener('resize', function () {
      close(false);
    });
    return { open: open, close: close };
  }

  var activeSidebarTab = 'layers';
  var setSidebarTabFn = null;

  // 1. Header: document dropdown, save group, undo/redo, right workflow actions & overflow.
  (function installHeader() {
    var left = document.querySelector('.menubar-left');
    var right = document.querySelector('.menubar-right');
    var name = document.getElementById('currentDocument');
    var saveBtn = document.getElementById('saveBtn');
    var changesBtn = document.getElementById('changesBtn');
    var saveStatus = document.getElementById('saveStatus');
    if (!left || !right || !name || !saveBtn) return;

    // Document switcher popover
    var docWrap = document.createElement('div');
    docWrap.className = 'ui-doc-switch';
    var docBtn = document.createElement('button');
    docBtn.type = 'button';
    docBtn.className = 'ui-doc-toggle';
    docBtn.setAttribute('aria-label', '切换 UI 文档');
    docBtn.title = '切换项目中的 UI 文档';
    docBtn.appendChild(name);
    var chevron = document.createElement('span');
    chevron.className = 'ui-doc-chevron';
    chevron.innerHTML = ICONS.chevronDown;
    docBtn.appendChild(chevron);

    var docMenu = document.createElement('div');
    docMenu.className = 'ui-doc-menu';
    docMenu.setAttribute('aria-label', 'UI 文档');
    docMenu.hidden = true;
    var docSearchRow = document.createElement('div');
    docSearchRow.className = 'ui-doc-search';
    var docSearch = document.createElement('input');
    docSearch.id = 'uiDocumentSearch';
    docSearch.type = 'search';
    docSearch.placeholder = '搜索 UI 文档';
    docSearch.setAttribute('aria-label', '搜索 UI 文档');
    docSearchRow.appendChild(docSearch);

    var refreshBtn = document.getElementById('openProjectBtn');
    if (refreshBtn) {
      refreshBtn.innerHTML = ICONS.refresh;
      refreshBtn.setAttribute('aria-label', '刷新项目文件');
      refreshBtn.title = '刷新项目文件';
      docSearchRow.appendChild(refreshBtn);
    }
    var docList = document.createElement('div');
    docList.className = 'ui-doc-list';
    docMenu.appendChild(docSearchRow);
    docMenu.appendChild(docList);
    docWrap.appendChild(docBtn);

    var docPop = installPopover(docWrap, docBtn, docMenu, docSearch, false);

    function renderDocuments() {
      var api = root.UrhoxProject;
      if (!api || !api.listDocuments) return;
      var query = docSearch.value.trim().toLowerCase();
      var files = api.listDocuments().filter(function (file) {
        return file.displayPath.toLowerCase().indexOf(query) >= 0;
      });
      docList.textContent = '';
      files.forEach(function (file) {
        var item = document.createElement('button');
        item.type = 'button';
        item.className = 'ui-doc-item' + (file.active ? ' active' : '');
        item.disabled = api.isBusy();
        item.setAttribute('aria-current', String(file.active));
        item.title = file.displayPath;
        var label = document.createElement('span');
        label.className = 'ui-doc-name';
        label.textContent = file.name + (file.dirty ? ' ·' : '');
        var dir = document.createElement('span');
        dir.className = 'muted truncate ui-doc-dir';
        var slash = file.displayPath.lastIndexOf('/');
        dir.textContent = slash > 0 ? file.displayPath.slice(0, slash) : '';
        item.appendChild(label);
        item.appendChild(dir);
        item.addEventListener('click', function () {
          docPop.close(false);
          api.openUiPath(file.path);
        });
        docList.appendChild(item);
      });
      if (!files.length) {
        var empty = document.createElement('p');
        empty.className = 'muted ui-doc-empty';
        empty.textContent = query ? '没有匹配的 UI 文档' : '当前项目暂无 UI 文档';
        docList.appendChild(empty);
      }
    }
    docSearch.addEventListener('input', renderDocuments);
    window.addEventListener('urhox:documentschange', renderDocuments);
    docBtn.addEventListener('click', renderDocuments);
    renderDocuments();

    // Save group (保存 + 变更 + 状态)
    var saveGroup = document.createElement('div');
    saveGroup.className = 'ui-save-group';
    saveGroup.appendChild(saveBtn);
    if (changesBtn) {
      changesBtn.title = '查看未保存的修改';
      saveGroup.appendChild(changesBtn);
    }
    if (saveStatus) saveGroup.appendChild(saveStatus);

    // Subtle undo / redo buttons
    var historyGroup = document.createElement('div');
    historyGroup.className = 'ui-history-group';
    var modKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
    var undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.id = 'undoBtn';
    undoBtn.className = 'ghost ui-icon-action';
    undoBtn.disabled = true;
    undoBtn.title = '撤销 (' + modKey + 'Z)';
    undoBtn.setAttribute('aria-label', '撤销');
    undoBtn.innerHTML = ICONS.undo;
    undoBtn.addEventListener('click', function () {
      if (root.UrhoxPreview && root.UrhoxPreview.undo) root.UrhoxPreview.undo();
    });
    var redoBtn = document.createElement('button');
    redoBtn.type = 'button';
    redoBtn.id = 'redoBtn';
    redoBtn.className = 'ghost ui-icon-action';
    redoBtn.disabled = true;
    redoBtn.title = '重做 (' + (modKey === '⌘' ? '⇧⌘Z' : 'Ctrl+Shift+Z') + ')';
    redoBtn.setAttribute('aria-label', '重做');
    redoBtn.innerHTML = ICONS.redo;
    redoBtn.addEventListener('click', function () {
      if (root.UrhoxPreview && root.UrhoxPreview.redo) root.UrhoxPreview.redo();
    });
    historyGroup.appendChild(undoBtn);
    historyGroup.appendChild(redoBtn);

    var appTitle = left.querySelector('.app-title');
    if (appTitle) {
      appTitle.after(docWrap);
      docWrap.after(saveGroup);
      saveGroup.after(historyGroup);
    } else {
      left.prepend(historyGroup);
      left.prepend(saveGroup);
      left.prepend(docWrap);
    }

    // Save status gentle auto-fade after saving
    if (saveStatus) {
      var prevState = '';
      var fadeTimer = 0;
      function syncSaveFeedback() {
        var state = saveStatus.dataset.state || '';
        clearTimeout(fadeTimer);
        var saved = state === 'clean' && prevState === 'saving';
        saveStatus.dataset.feedback = state === 'clean' && !saved ? 'hidden' : 'shown';
        if (saved) {
          fadeTimer = setTimeout(function () {
            if (saveStatus.dataset.state === 'clean') saveStatus.dataset.feedback = 'hidden';
          }, 2500);
        }
        prevState = state;
      }
      new MutationObserver(syncSaveFeedback).observe(saveStatus, {
        attributes: true,
        attributeFilter: ['data-state'],
      });
      syncSaveFeedback();
    }

    // Right actions: shortcuts, compare, check UI, adapt, AI Skill, more(...)
    var shortcutsBtn = document.getElementById('shortcutsBtn');
    if (shortcutsBtn) right.appendChild(shortcutsBtn);
    ['#compareToggle', '#checkUiBtn', '#adaptBtn', '#skillHelpBtn'].forEach(function (selector) {
      var el = document.querySelector(selector);
      if (el) right.appendChild(el);
    });

    // Overflow menu (...)
    var moreWrap = document.createElement('div');
    moreWrap.className = 'ui-more';
    var moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'ghost ui-icon-action ui-more-toggle';
    moreBtn.setAttribute('aria-label', '更多工具');
    moreBtn.title = '更多工具';
    moreBtn.innerHTML = ICONS.ellipsis;
    var moreMenu = document.createElement('div');
    moreMenu.className = 'ui-more-menu';
    moreMenu.setAttribute('role', 'menu');
    moreMenu.hidden = true;
    var baseOverflowAnchor = document.createElement('div');
    baseOverflowAnchor.className = 'ui-more-sep';
    baseOverflowAnchor.hidden = true;
    moreMenu.appendChild(baseOverflowAnchor);
    ['#overlapBtn', '#resetLayoutBtn', '#canvasRefreshBtn'].forEach(function (selector) {
      var el = document.querySelector(selector);
      if (el) {
        el.setAttribute('role', 'menuitem');
        moreMenu.appendChild(el);
      }
    });
    moreWrap.appendChild(moreBtn);
    right.appendChild(moreWrap);
    var morePop = installPopover(moreWrap, moreBtn, moreMenu, null, true);
    moreMenu.addEventListener('click', function (event) {
      if (event.target.closest('button')) morePop.close(false);
    });

    // Responsive topbar compaction: keep zero horizontal overflow on narrow iframes (e.g. 592px)
    var responsiveTools = [
      { id: 'skillHelpBtn', minWidth: 940 },
      { id: 'adaptBtn', minWidth: 860 },
      { id: 'checkUiBtn', minWidth: 760 },
      { id: 'compareToggle', minWidth: 680 },
      { id: 'shortcutsBtn', minWidth: 620 },
    ];
    function syncOverflowBadge() {
      var hasErr = !!moreMenu.querySelector('.has-ui-errors');
      moreBtn.classList.toggle('has-overflow-errors', hasErr);
    }
    function syncResponsiveHeader() {
      var w = window.innerWidth || docEl.clientWidth || 1200;
      var movedAny = false;
      responsiveTools.forEach(function (item) {
        var el = document.getElementById(item.id);
        if (!el) return;
        if (w < item.minWidth) {
          movedAny = true;
          if (el.parentElement !== moreMenu) {
            el.setAttribute('role', 'menuitem');
            moreMenu.insertBefore(el, baseOverflowAnchor);
          }
        } else if (el.parentElement !== right) {
          el.removeAttribute('role');
          right.insertBefore(el, moreWrap);
        }
      });
      baseOverflowAnchor.hidden = !movedAny;
      syncOverflowBadge();
    }
    window.addEventListener('resize', syncResponsiveHeader);
    new MutationObserver(syncOverflowBadge).observe(moreMenu, {
      attributes: true,
      subtree: true,
      attributeFilter: ['class'],
    });
    syncResponsiveHeader();

    // Auto-badge adapt button when issues exist
    var adaptBtn = document.getElementById('adaptBtn');
    if (adaptBtn) {
      var adaptTimer = 0;
      function syncAdaptBadge() {
        var api = root.UrhoxPreview;
        var checker = root.UrhoxAdapt;
        if (!api || !checker || !api.tree || !api.canProbe || (api.isOpening && api.isOpening())) return;
        Promise.resolve(checker.run())
          .then(function (report) {
            var count =
              report && report.issues
                ? report.issues.filter(function (item) {
                    return item.severity !== 'hint';
                  }).length
                : 0;
            adaptBtn.classList.toggle('has-ui-errors', count > 0);
            if (count) adaptBtn.setAttribute('data-error-count', String(count));
            else adaptBtn.removeAttribute('data-error-count');
          })
          .catch(function () {});
      }
      function scheduleAdapt() {
        clearTimeout(adaptTimer);
        adaptTimer = setTimeout(syncAdaptBadge, 300);
      }
      window.addEventListener('urhox:documentchange', scheduleAdapt);
      window.addEventListener('urhox:documentschange', scheduleAdapt);
      scheduleAdapt();
    }
  })();

  // 2. Left Sidebar: 图层 | 资产 tabs + merged search/delete + filters + moved project assets
  (function installSidebar() {
    var hierarchy = document.querySelector('.hierarchy');
    var panelTitle = hierarchy && hierarchy.querySelector('.panel-title');
    var localSearch = hierarchy && hierarchy.querySelector('.local-search');
    var treeEl = document.getElementById('tree');
    if (!hierarchy || !panelTitle || !localSearch || !treeEl) return;

    var tabBar = document.createElement('div');
    tabBar.className = 'ui-sidebar-tabs';
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', '左侧工作区');

    function makeTab(id, label) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ui-sidebar-tab';
      btn.setAttribute('role', 'tab');
      btn.dataset.sidebarTab = id;
      btn.textContent = label;
      btn.addEventListener('click', function () {
        setSidebarTab(id);
      });
      return btn;
    }

    var layersTab = makeTab('layers', '图层');
    var assetsTab = makeTab('assets', '资产');
    tabBar.appendChild(layersTab);
    tabBar.appendChild(assetsTab);
    hierarchy.insertBefore(tabBar, hierarchy.firstChild);

    // Merge search + delete into panel-title row (exact Web Screenshot-1 layout)
    var searchWrap = document.createElement('div');
    searchWrap.className = 'ui-tree-search';
    while (localSearch.firstChild) searchWrap.appendChild(localSearch.firstChild);
    localSearch.hidden = true;

    var deleteBtn = document.getElementById('treeDeleteBtn');
    if (deleteBtn) {
      deleteBtn.innerHTML = ICONS.trash;
      deleteBtn.setAttribute('aria-label', '删除选中节点');
      deleteBtn.title = '删除选中节点';
      deleteBtn.classList.add('ui-icon-action');
    }
    var addMenu = panelTitle.querySelector('.add-menu');
    if (addMenu) panelTitle.insertBefore(searchWrap, addMenu);
    else panelTitle.appendChild(searchWrap);

    // Tree filter pills (仅可见 / 隐藏空壳)
    var filterRow = document.createElement('div');
    filterRow.className = 'ui-tree-filters';
    function makeFilter(key, label, title) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ui-filter-pill';
      btn.dataset.treeFilter = key;
      btn.setAttribute('aria-pressed', 'false');
      btn.title = title;
      btn.textContent = label;
      btn.addEventListener('click', function () {
        var next = btn.getAttribute('aria-pressed') !== 'true';
        btn.setAttribute('aria-pressed', String(next));
        btn.classList.toggle('active', next);
        if (root.UrhoxPreview && root.UrhoxPreview.setTreeFilter) {
          root.UrhoxPreview.setTreeFilter(key, next);
        }
      });
      return btn;
    }
    filterRow.appendChild(makeFilter('onlyVisible', '仅可见', '只显示画布中可见的节点'));
    filterRow.appendChild(makeFilter('hideShells', '隐藏空壳', '折叠透明布局容器，直接聚焦视觉节点'));
    hierarchy.insertBefore(filterRow, treeEl);

    // Assets pane inside left sidebar (replaces the old bottom project-bar)
    var assetsPane = document.createElement('div');
    assetsPane.className = 'ui-assets-pane';
    assetsPane.hidden = true;

    var replaceHeader = document.createElement('div');
    replaceHeader.className = 'ui-assets-replace';
    var bottomListTitle = document.getElementById('bottomListTitle');
    var cancelReplaceBtn = document.getElementById('cancelReplaceBtn');
    if (bottomListTitle) replaceHeader.appendChild(bottomListTitle);
    if (cancelReplaceBtn) replaceHeader.appendChild(cancelReplaceBtn);
    assetsPane.appendChild(replaceHeader);

    var assetSearchBar = document.createElement('div');
    assetSearchBar.className = 'ui-assets-toolbar';
    var entrySearch = document.getElementById('entrySearch');
    var entrySearchCount = document.getElementById('entrySearchCount');
    var viewListBtn = document.getElementById('viewListBtn');
    var viewIconBtn = document.getElementById('viewIconBtn');
    if (entrySearch) assetSearchBar.appendChild(entrySearch);
    if (entrySearchCount) assetSearchBar.appendChild(entrySearchCount);
    var viewSwitch = document.createElement('div');
    viewSwitch.className = 'ui-view-switch';
    if (viewListBtn) {
      viewListBtn.innerHTML = ICONS.list;
      viewListBtn.setAttribute('aria-label', '列表视图');
      viewListBtn.title = '列表视图';
      viewSwitch.appendChild(viewListBtn);
    }
    if (viewIconBtn) {
      viewIconBtn.innerHTML = ICONS.grid;
      viewIconBtn.setAttribute('aria-label', '图标视图');
      viewIconBtn.title = '图标视图';
      viewSwitch.appendChild(viewIconBtn);
    }
    assetSearchBar.appendChild(viewSwitch);
    assetsPane.appendChild(assetSearchBar);

    var dirsDetails = document.createElement('details');
    dirsDetails.className = 'ui-assets-dirs';
    var dirsSummary = document.createElement('summary');
    dirsSummary.textContent = '目录筛选';
    dirsDetails.appendChild(dirsSummary);
    var projectDirs = document.getElementById('projectDirs');
    if (projectDirs) dirsDetails.appendChild(projectDirs);
    assetsPane.appendChild(dirsDetails);

    var projectFiles = document.getElementById('projectFiles');
    if (projectFiles) assetsPane.appendChild(projectFiles);
    hierarchy.appendChild(assetsPane);

    var cancellingPick = false;
    function setSidebarTab(tab) {
      activeSidebarTab = tab === 'assets' ? 'assets' : 'layers';
      var isAssets = activeSidebarTab === 'assets';
      layersTab.setAttribute('aria-selected', String(!isAssets));
      assetsTab.setAttribute('aria-selected', String(isAssets));
      hierarchy.classList.toggle('ui-assets-active', isAssets);
      assetsPane.hidden = !isAssets;
      if (isAssets) {
        var projectTabBtn = document.querySelector('.tab-btn[data-tab="project"]');
        if (projectTabBtn && !projectTabBtn.classList.contains('active')) projectTabBtn.click();
      } else if (
        !cancellingPick &&
        document.body.classList.contains('picking-image') &&
        root.UrhoxProject &&
        typeof root.UrhoxProject.cancelReplaceImage === 'function'
      ) {
        cancellingPick = true;
        try {
          root.UrhoxProject.cancelReplaceImage();
        } finally {
          cancellingPick = false;
        }
      }
    }
    setSidebarTabFn = setSidebarTab;
    setSidebarTab('layers');
  })();

  // 3. Canvas Floating Vertical Tool Pill + Top-Right View Controls + Breadcrumb
  var resetToolbarPos = null;
  (function installCanvasChrome() {
    var pane = document.querySelector('.canvas-pane');
    var toolbar = document.querySelector('.canvas-toolbar');
    var transformBar = document.querySelector('.transform-toolbar');
    if (!pane || !toolbar) return;

    // Hide redundant buttons (same as Web)
    ['#treeAddBtn', '#treeRefreshBtn', '#pickToolBtn', '#scaleBadge', '.menubar-right .sep'].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (el) el.hidden = true;
    });
    var pickBtn = document.getElementById('pickToolBtn');
    if (pickBtn && pickBtn.parentElement && pickBtn.parentElement.classList.contains('tool-group')) {
      pickBtn.parentElement.hidden = true;
    }
    var inspectorTransformsEnabled =
      !host ||
      hostLayout.inspectorTransforms === true ||
      (hostLayout.unifiedChrome === true && hostLayout.inspectorTransforms !== false);
    if (transformBar && inspectorTransformsEnabled) transformBar.hidden = true;

    // Replace canvas toolbar buttons with crisp Lucide SVG icons
    var iconMap = [
      ['#canvasAddBtn', ICONS.plus, '添加控件'],
      ['[data-align="left"]', ICONS.alignLeft, '左对齐'],
      ['[data-align="hcenter"]', ICONS.alignHCenter, '水平居中'],
      ['[data-align="right"]', ICONS.alignRight, '右对齐'],
      ['[data-align="top"]', ICONS.alignTop, '顶对齐'],
      ['[data-align="vcenter"]', ICONS.alignVCenter, '垂直居中'],
      ['[data-align="bottom"]', ICONS.alignBottom, '底对齐'],
      ['[data-dist="x"]', ICONS.distX, '水平均分'],
      ['[data-dist="y"]', ICONS.distY, '垂直均分'],
      ['#groupBtn', ICONS.group, '编组 (⌘G)'],
      ['#ungroupBtn', ICONS.ungroup, '解组 (⇧⌘G)'],
    ];
    iconMap.forEach(function (entry) {
      var el = toolbar.querySelector(entry[0]);
      if (!el) return;
      el.innerHTML = entry[1];
      if (!el.dataset.baseTitle) el.dataset.baseTitle = entry[2];
      if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', entry[2]);
      if (el.hasAttribute('data-align')) {
        el.title = el.disabled ? entry[2] + '（需按住 Shift 或框选 ≥2 个控件）' : entry[2];
      } else if (el.hasAttribute('data-dist')) {
        el.title = el.disabled ? entry[2] + '（需按住 Shift 或框选 ≥3 个控件）' : entry[2];
      } else if (!el.title) {
        el.title = entry[2];
      }
    });

    // Draggable vertical pill grip handle
    var grip = document.createElement('button');
    grip.type = 'button';
    grip.className = 'ui-toolbar-grip';
    grip.setAttribute('aria-label', '拖动工具条');
    grip.title = '拖动工具条位置';
    grip.innerHTML = ICONS.grip;
    toolbar.insertBefore(grip, toolbar.firstChild);
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', '画布编辑工具');

    // Drag-to-reposition bounded inside canvas-pane
    (function bindToolbarDrag() {
      var customPos = null;
      function applyPos(x, y) {
        var maxX = Math.max(8, pane.clientWidth - toolbar.offsetWidth - 8);
        var maxY = Math.max(8, pane.clientHeight - toolbar.offsetHeight - 8);
        var cx = Math.max(8, Math.min(maxX, x));
        var cy = Math.max(8, Math.min(maxY, y));
        toolbar.style.left = cx + 'px';
        toolbar.style.top = cy + 'px';
        toolbar.style.transform = 'none';
        customPos = { x: cx, y: cy };
      }
      resetToolbarPos = function () {
        customPos = null;
        toolbar.style.left = '';
        toolbar.style.top = '';
        toolbar.style.transform = '';
      };
      grip.addEventListener('pointerdown', function (event) {
        if (event.button !== 0) return;
        event.preventDefault();
        document.querySelectorAll('.add-pop').forEach(function (pop) {
          pop.classList.add('hidden');
        });
        var paneRect = pane.getBoundingClientRect();
        var barRect = toolbar.getBoundingClientRect();
        var offsetX = event.clientX - barRect.left;
        var offsetY = event.clientY - barRect.top;
        grip.classList.add('dragging');
        if (typeof grip.setPointerCapture === 'function') {
          try {
            grip.setPointerCapture(event.pointerId);
          } catch (_) {}
        }
        function onMove(ev) {
          applyPos(ev.clientX - paneRect.left - offsetX, ev.clientY - paneRect.top - offsetY);
        }
        function onEnd() {
          grip.classList.remove('dragging');
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onEnd);
          window.removeEventListener('pointercancel', onEnd);
        }
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onEnd);
        window.addEventListener('pointercancel', onEnd);
      });
      window.addEventListener('resize', function () {
        if (customPos) applyPos(customPos.x, customPos.y);
      });
    })();

    var resetBtn = document.getElementById('resetLayoutBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (resetToolbarPos) resetToolbarPos();
      });
    }

    // Move #meta to canvas-pane and only show when missing-component warning exists
    var meta = document.getElementById('meta');
    if (meta) {
      pane.appendChild(meta);
      function syncMetaVisibility() {
        meta.hidden = (meta.textContent || '').indexOf('缺少组件') < 0;
      }
      new MutationObserver(syncMetaVisibility).observe(meta, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      syncMetaVisibility();
    }

    // Pin add-pop menus to document.body so scrolling toolbar never clips them
    var rowAnchor = null;
    document.addEventListener(
      'pointerdown',
      function (event) {
        var hit = event.target && event.target.closest ? event.target.closest('.tree-add') : null;
        rowAnchor = hit ? hit.getBoundingClientRect() : null;
      },
      true
    );
    document.querySelectorAll('.add-menu').forEach(function (menuRoot) {
      var pop = menuRoot.querySelector('.add-pop');
      var toggle = menuRoot.querySelector('.add-toggle:not(#treeDeleteBtn)');
      if (!pop || !toggle) return;
      document.body.appendChild(pop);
      function placePop() {
        if (pop.classList.contains('hidden')) return;
        var box = rowAnchor && pop.id === 'treeAddPop' ? rowAnchor : toggle.getBoundingClientRect();
        pop.style.position = 'fixed';
        var top = pop.id === 'canvasAddPop' ? box.top : box.bottom + 4;
        var left = pop.id === 'canvasAddPop' ? box.right + 10 : box.left;
        pop.style.top = Math.max(8, Math.min(window.innerHeight - pop.offsetHeight - 8, top)) + 'px';
        pop.style.left = Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, left)) + 'px';
      }
      new MutationObserver(placePop).observe(pop, { attributes: true, attributeFilter: ['class'] });
      window.addEventListener('resize', placePop);
    });

    // Top-Right Floating View Controls (Screen dropdown + Orientation icon + Zoom dropdown + Fit)
    var viewControls = document.createElement('div');
    viewControls.className = 'ui-view-controls';

    var deviceLabel = document.querySelector('.menubar .device-label');
    var deviceSelect = document.getElementById('deviceSelect');
    var orientControl = document.querySelector('.menubar .orientation-control');
    var zoomLabel = document.getElementById('zoomLabel');
    var fitBtn = document.getElementById('fitBtn');

    // Screen dropdown wrapping native #deviceSelect (kept hidden as source of truth)
    if (deviceLabel && deviceSelect) {
      var screenWrap = document.createElement('div');
      screenWrap.className = 'ui-screen-wrap';
      var screenBtn = document.createElement('button');
      screenBtn.type = 'button';
      screenBtn.className = 'ui-vc-btn ui-screen-toggle';
      screenBtn.title = '切换预览屏幕分辨率';
      var screenIcon = document.createElement('span');
      screenIcon.className = 'ui-vc-icon';
      screenIcon.innerHTML = ICONS.screen;
      var screenText = document.createElement('span');
      screenText.className = 'ui-screen-label';
      screenBtn.appendChild(screenIcon);
      screenBtn.appendChild(screenText);

      var screenMenu = document.createElement('div');
      screenMenu.className = 'ui-vc-menu ui-screen-menu';
      screenMenu.setAttribute('role', 'menu');
      screenMenu.hidden = true;

      var screenPop = installPopover(screenWrap, screenBtn, screenMenu, null, true);

      function formatDeviceLabel(opt) {
        if (!opt) return '1080p';
        var txt = String(opt.textContent || opt.value || '').replace(/\s*·\s*DPR.*$/i, '').trim();
        return txt || opt.value;
      }
      function rebuildScreenMenu() {
        screenMenu.textContent = '';
        Array.prototype.forEach.call(deviceSelect.options, function (opt) {
          var item = document.createElement('button');
          item.type = 'button';
          item.className = 'ui-vc-item' + (opt.value === deviceSelect.value ? ' active' : '');
          item.setAttribute('role', 'menuitem');
          item.disabled = !!deviceSelect.disabled;
          item.textContent = opt.textContent;
          item.addEventListener('click', function () {
            screenPop.close(false);
            if (deviceSelect.disabled) return;
            if (deviceSelect.value !== opt.value || opt.value === 'customize') {
              deviceSelect.value = opt.value;
              deviceSelect.dispatchEvent(new Event('change', { bubbles: true }));
            }
          });
          screenMenu.appendChild(item);
        });
        var selected = deviceSelect.options[deviceSelect.selectedIndex];
        screenText.textContent = formatDeviceLabel(selected);
        screenBtn.disabled = !!deviceSelect.disabled;
        if (screenBtn.disabled) screenPop.close(false);
        screenBtn.title = screenBtn.disabled
          ? '组件模式不可切换屏幕分辨率'
          : '预览屏幕：' + (selected ? selected.textContent : '');
      }
      deviceSelect.tabIndex = -1;
      deviceSelect.setAttribute('aria-hidden', 'true');
      deviceSelect.addEventListener('change', rebuildScreenMenu);
      new MutationObserver(rebuildScreenMenu).observe(deviceSelect, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['disabled'],
      });
      rebuildScreenMenu();

      deviceLabel.classList.add('ui-sr-source');
      deviceLabel.setAttribute('aria-hidden', 'true');
      screenWrap.appendChild(deviceLabel);
      screenWrap.appendChild(screenBtn);
      viewControls.appendChild(screenWrap);
    }

    // Single Orientation toggle button synced with hidden radios
    if (orientControl) {
      orientControl.classList.add('ui-sr-source');
      orientControl.setAttribute('aria-hidden', 'true');
      Array.prototype.forEach.call(
        orientControl.querySelectorAll('input[name="orientation"]'),
        function (radio) {
          radio.tabIndex = -1;
          radio.setAttribute('aria-hidden', 'true');
        }
      );
      viewControls.appendChild(orientControl);
      var orientBtn = document.createElement('button');
      orientBtn.type = 'button';
      orientBtn.id = 'orientationToggleBtn';
      orientBtn.className = 'ui-vc-btn ui-vc-icon-btn';
      function syncOrient() {
        var radios = Array.prototype.slice.call(
          orientControl.querySelectorAll('input[name="orientation"]')
        );
        var checked = orientControl.querySelector('input[name="orientation"]:checked');
        var isLand = checked && checked.value === 'landscape';
        var allDisabled = radios.length > 0 && radios.every(function (r) { return !!r.disabled; });
        orientBtn.disabled = allDisabled;
        orientBtn.innerHTML = isLand ? ICONS.landscape : ICONS.portrait;
        orientBtn.title = allDisabled
          ? '组件模式不可切换横竖屏'
          : isLand
          ? '当前横屏 · 点击切竖屏'
          : '当前竖屏 · 点击切横屏';
        orientBtn.setAttribute('aria-label', orientBtn.title);
      }
      orientBtn.addEventListener('click', function () {
        if (orientBtn.disabled) return;
        var checked = orientControl.querySelector('input[name="orientation"]:checked');
        var nextVal = checked && checked.value === 'landscape' ? 'portrait' : 'landscape';
        var target = orientControl.querySelector('input[name="orientation"][value="' + nextVal + '"]');
        if (target && !target.disabled) {
          target.checked = true;
          target.dispatchEvent(new Event('change', { bubbles: true }));
        }
        syncOrient();
      });
      orientControl.addEventListener('change', syncOrient);
      new MutationObserver(syncOrient).observe(orientControl, { attributes: true, subtree: true });
      syncOrient();
      viewControls.appendChild(orientBtn);
    }

    // Zoom dropdown synced with #zoomLabel
    if (zoomLabel) {
      zoomLabel.classList.add('ui-sr-source');
      viewControls.appendChild(zoomLabel);
      var zoomWrap = document.createElement('div');
      zoomWrap.className = 'ui-zoom-wrap';
      var zoomBtn = document.createElement('button');
      zoomBtn.type = 'button';
      zoomBtn.className = 'ui-vc-btn ui-zoom-toggle';
      zoomBtn.textContent = zoomLabel.textContent || '100%';
      zoomBtn.title = '缩放画布';
      var zoomMenu = document.createElement('div');
      zoomMenu.className = 'ui-vc-menu ui-zoom-menu';
      zoomMenu.setAttribute('role', 'menu');
      zoomMenu.hidden = true;
      var zoomPop = installPopover(zoomWrap, zoomBtn, zoomMenu, null, true);
      function addZoomItem(text, run, strong) {
        var el = document.createElement('button');
        el.type = 'button';
        el.className = 'ui-vc-item' + (strong ? ' strong' : '');
        el.setAttribute('role', 'menuitem');
        el.textContent = text;
        el.addEventListener('click', function () {
          zoomPop.close(false);
          run();
        });
        zoomMenu.appendChild(el);
      }
      addZoomItem(
        '适应窗口',
        function () {
          if (fitBtn) fitBtn.click();
        },
        true
      );
      [25, 50, 75, 100, 150, 200].forEach(function (pct) {
        addZoomItem(pct + '%', function () {
          if (root.UrhoxView && root.UrhoxView.setZoom) root.UrhoxView.setZoom(pct / 100);
        });
      });
      new MutationObserver(function () {
        zoomBtn.textContent = zoomLabel.textContent || '100%';
      }).observe(zoomLabel, { childList: true, characterData: true, subtree: true });
      zoomWrap.appendChild(zoomBtn);
      viewControls.appendChild(zoomWrap);
    }

    // Ruler toggle button (Shift+R)
    var rulerBtn = document.createElement('button');
    rulerBtn.type = 'button';
    rulerBtn.id = 'rulerToggleBtn';
    rulerBtn.className = 'ui-vc-btn ui-vc-icon-btn';
    rulerBtn.innerHTML = ICONS.ruler;
    rulerBtn.title = '标尺 (Shift+R)，拖出参考线';
    rulerBtn.setAttribute('aria-label', '标尺 (Shift+R)');
    viewControls.appendChild(rulerBtn);

    // Fit button icon
    if (fitBtn) {
      fitBtn.innerHTML = ICONS.fit;
      fitBtn.className = 'ui-vc-btn ui-vc-icon-btn';
      fitBtn.setAttribute('aria-label', '适应画布');
      fitBtn.title = '适应画布 (0)';
      viewControls.appendChild(fitBtn);
    }

    pane.appendChild(viewControls);

    // Floating unobtrusive breadcrumb pill at bottom-left of canvas
    var crumbBar = document.createElement('div');
    crumbBar.className = 'ui-breadcrumb';
    crumbBar.setAttribute('aria-label', '节点层级路径');
    var crumbTrail = document.createElement('div');
    crumbTrail.id = 'breadcrumbTrail';
    crumbTrail.className = 'breadcrumb-trail';
    crumbBar.appendChild(crumbTrail);
    pane.appendChild(crumbBar);
  })();

  // 4. Panel Collapse Buttons inside Headers (and Floating Restore when Collapsed)
  (function installPanelToggles() {
    var pane = document.querySelector('.canvas-pane');
    if (!pane) return;
    ['left', 'right'].forEach(function (side) {
      var original = document.querySelector('.split-toggle[data-toggle="' + side + '"]');
      var header = document.querySelector(
        side === 'left' ? '.ui-sidebar-tabs' : '.inspector > .panel-title'
      );
      if (!original || !header) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ui-panel-toggle';
      btn.dataset.side = side;
      function sync() {
        var expanded = original.getAttribute('aria-expanded') !== 'false';
        var focused = document.activeElement === btn;
        btn.setAttribute('aria-expanded', String(expanded));
        var label = (expanded ? '收起' : '展开') + (side === 'left' ? '左侧面板' : '属性面板');
        btn.setAttribute('aria-label', label);
        btn.title = label;
        btn.innerHTML =
          side === 'left'
            ? expanded
              ? ICONS.panelLeftClose
              : ICONS.panelLeftOpen
            : expanded
            ? ICONS.panelRightClose
            : ICONS.panelRightOpen;
        if (expanded) {
          if (btn.parentElement !== header) {
            if (side === 'left') header.insertBefore(btn, header.firstChild);
            else header.appendChild(btn);
          }
        } else if (btn.parentElement !== pane) {
          pane.appendChild(btn);
        }
        if (focused) btn.focus();
      }
      btn.addEventListener('click', function () {
        original.click();
      });
      new MutationObserver(sync).observe(original, {
        attributes: true,
        attributeFilter: ['aria-expanded'],
      });
      sync();
    });
  })();

  // 5. Inspector header (node badge + ↑ 父级 button) + compact X/Y/W/H labels + switch roles
  (function installInspectorPolish() {
    var inspTitle = document.querySelector('.inspector > .panel-title');
    if (inspTitle) {
      var titleText = document.createElement('span');
      titleText.id = 'inspectorNodeBadge';
      titleText.className = 'ui-insp-title truncate';
      titleText.textContent = inspTitle.textContent.trim() || '控件属性';
      var existingToggle = inspTitle.querySelector('.ui-panel-toggle');
      inspTitle.textContent = '';
      inspTitle.appendChild(titleText);
      var parentBtn = document.createElement('button');
      parentBtn.type = 'button';
      parentBtn.id = 'selectParentBtn';
      parentBtn.className = 'ui-parent-btn hidden';
      parentBtn.textContent = '↑ 父级';
      parentBtn.title = '选中父节点';
      parentBtn.addEventListener('click', function () {
        if (root.UrhoxPreview && root.UrhoxPreview.selectParent) root.UrhoxPreview.selectParent();
      });
      inspTitle.appendChild(parentBtn);
      if (existingToggle) inspTitle.appendChild(existingToggle);
    }

    var inspector = document.getElementById('inspector');
    if (!inspector) return;
    function polishFields() {
      inspector.querySelectorAll('input[type="checkbox"]').forEach(function (input) {
        if (input.getAttribute('role') !== 'switch') input.setAttribute('role', 'switch');
      });
      inspector.querySelectorAll('.inspector-transforms label').forEach(function (label) {
        if (label.querySelector('.ui-transform-control')) return;
        var input = label.querySelector('input');
        if (!input) return;
        var suffix = input.nextSibling;
        var control = document.createElement('div');
        control.className = 'ui-transform-control';
        label.insertBefore(control, input);
        control.appendChild(input);
        if (suffix && suffix.nodeType === 3 && suffix.textContent.trim()) {
          var unit = document.createElement('span');
          unit.className = 'ui-transform-unit';
          unit.textContent = suffix.textContent.trim();
          label.removeChild(suffix);
          control.appendChild(unit);
        }
      });
      var compactLabels = { left: 'X', top: 'Y', width: 'W', height: 'H' };
      Object.keys(compactLabels).forEach(function (key) {
        var cell = inspector.querySelector('[data-field="' + key + '"]');
        var caption = cell && cell.querySelector('.insp-key');
        if (caption && caption.textContent !== compactLabels[key]) {
          caption.textContent = compactLabels[key];
        }
      });
    }
    new MutationObserver(polishFields).observe(inspector, { childList: true, subtree: true });
    polishFields();
  })();

  // 6. Comparison alignment popover placement (never clipped on narrow viewports)
  (function placeComparisonAlignment() {
    var panel = document.querySelector('.comparison-alignment');
    var details = panel && panel.parentElement;
    if (!details) return;
    function place() {
      if (!details.open) return;
      var summary = details.querySelector('summary');
      if (!summary) return;
      var anchor = summary.getBoundingClientRect();
      panel.style.left =
        Math.max(12, Math.min(anchor.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 12)) + 'px';
      panel.style.top =
        Math.max(12, Math.min(anchor.bottom + 8, window.innerHeight - panel.offsetHeight - 12)) + 'px';
    }
    details.addEventListener('toggle', place);
    window.addEventListener('resize', place);
  })();

  // 7. Obstacle-avoiding viewport calculation (exact Web previewViewport algorithm)
  function previewViewport(content) {
    var preview = document.getElementById('preview');
    if (!preview) return null;
    var box = preview.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    var candidates = [{ left: 0, top: 0, width: box.width, height: box.height }];
    ['.canvas-toolbar', '.ui-view-controls'].forEach(function (selector) {
      var element = document.querySelector(selector);
      if (!element) return;
      var obstacle = element.getBoundingClientRect();
      if (!obstacle.width || !obstacle.height) return;
      var x1 = obstacle.left - box.left - 12;
      var x2 = obstacle.right - box.left + 12;
      var y1 = obstacle.top - box.top - 12;
      var y2 = obstacle.bottom - box.top + 12;
      var next = [];
      candidates.forEach(function (area) {
        var right = area.left + area.width;
        var bottom = area.top + area.height;
        if (x2 <= area.left || x1 >= right || y2 <= area.top || y1 >= bottom) {
          next.push(area);
          return;
        }
        next.push({ left: area.left, top: area.top, width: x1 - area.left, height: area.height });
        next.push({ left: x2, top: area.top, width: right - x2, height: area.height });
        next.push({ left: area.left, top: area.top, width: area.width, height: y1 - area.top });
        next.push({ left: area.left, top: y2, width: area.width, height: bottom - y2 });
      });
      candidates = next.filter(function (area) {
        return area.width > 0 && area.height > 0;
      });
    });
    var centerX = box.width / 2;
    var centerY = box.height / 2;
    candidates = candidates
      .map(function (area) {
        var halfW = Math.min(centerX - area.left, area.left + area.width - centerX);
        var halfH = Math.min(centerY - area.top, area.top + area.height - centerY);
        return { left: centerX - halfW, top: centerY - halfH, width: halfW * 2, height: halfH * 2 };
      })
      .filter(function (area) {
        return area.width > 0 && area.height > 0;
      });
    if (!candidates.length) candidates = [{ left: 0, top: 0, width: box.width, height: box.height }];
    function score(area) {
      return Math.min(area.width / Math.max(1, content.width), area.height / Math.max(1, content.height));
    }
    candidates.sort(function (a, b) {
      return score(b) - score(a) || b.width * b.height - a.width * a.height;
    });
    var best = candidates[0];
    if (!best) return null;
    var pad = Math.min(32, best.width * 0.1, best.height * 0.1);
    var padTop = docEl.classList.contains('ui-rulers-on') ? Math.max(pad, 50) : pad;
    return {
      left: best.left + pad,
      top: best.top + padTop,
      width: Math.max(40, best.width - pad * 2),
      height: Math.max(40, best.height - padTop - pad),
    };
  }

  // 8. Artboard Rulers & Draggable Reference Guides (matching Live UI Workbench)
  var syncRulersFn = null;
  var userGuides = [];
  (function installRulers() {
    var preview = document.getElementById('preview');
    var rulerBtn = document.getElementById('rulerToggleBtn');
    if (!preview) return;

    var STORAGE_KEY = 'urhox-ui-rulers';
    var rulersEnabled = true;
    try {
      if (localStorage.getItem(STORAGE_KEY) === '0') rulersEnabled = false;
    } catch (_) {}

    var holder = document.createElement('div');
    holder.className = 'ui-rulers';
    var rulerX = document.createElement('canvas');
    rulerX.className = 'ui-ruler ui-ruler-x';
    rulerX.title = '拖出水平参考线 · 右键删线 · 双击标尺清空';
    var rulerY = document.createElement('canvas');
    rulerY.className = 'ui-ruler ui-ruler-y';
    rulerY.title = '拖出垂直参考线 · 右键删线 · 双击标尺清空';

    var SVG_NS = 'http://www.w3.org/2000/svg';
    var guidesSvg = document.createElementNS(SVG_NS, 'svg');
    guidesSvg.setAttribute('class', 'ui-guides-svg');
    guidesSvg.setAttribute('aria-hidden', 'true');

    holder.appendChild(guidesSvg);
    holder.appendChild(rulerX);
    holder.appendChild(rulerY);
    preview.appendChild(holder);

    var dragGuide = null;
    var lastDocPath = null;

    function getArtboardMetrics() {
      var canvas = document.getElementById('stage');
      var api = root.UrhoxPreview;
      if (!canvas || !canvas.width || !canvas.height || !api) return null;
      var frame = preview.getBoundingClientRect();
      var rect = canvas.getBoundingClientRect();
      if (!frame.width || !frame.height || !rect.width || !rect.height) return null;
      var scaleX = rect.width / canvas.width;
      var scaleY = rect.height / canvas.height;
      var originX = Number(canvas.dataset.originX || 0);
      var originY = Number(canvas.dataset.originY || 0);
      var fit = api.contentTransform ? api.contentTransform() : { x: 0, y: 0, scale: 1 };
      var design = api.designSize ? api.designSize() : { width: canvas.width - originX * 2, height: canvas.height - originY * 2 };
      if (!design || design.width <= 0 || design.height <= 0) return null;
      var left = rect.left - frame.left + (originX + fit.x) * scaleX;
      var top = rect.top - frame.top + (originY + fit.y) * scaleY;
      var width = design.width * fit.scale * scaleX;
      var height = design.height * fit.scale * scaleY;
      return {
        frame: frame,
        left: left,
        top: top,
        width: width,
        height: height,
        designW: design.width,
        designH: design.height,
      };
    }

    function renderGuides(metrics) {
      while (guidesSvg.firstChild) guidesSvg.removeChild(guidesSvg.firstChild);
      if (!rulersEnabled || !metrics || !userGuides.length) return;
      var light = docEl.dataset.theme === 'light';
      var stroke = light ? '#0c98a1' : '#38d9cf';
      var pillBg = light ? '#0c6f76' : '#102b3c';
      var pillFg = light ? '#ffffff' : '#9eeaff';

      userGuides.forEach(function (g) {
        var line = document.createElementNS(SVG_NS, 'line');
        var px;
        if (g.axis === 'x') {
          px = metrics.left + (g.pos / metrics.designW) * metrics.width;
          line.setAttribute('x1', String(px));
          line.setAttribute('x2', String(px));
          line.setAttribute('y1', String(metrics.top));
          line.setAttribute('y2', String(metrics.top + metrics.height));
        } else {
          px = metrics.top + (g.pos / metrics.designH) * metrics.height;
          line.setAttribute('x1', String(metrics.left));
          line.setAttribute('x2', String(metrics.left + metrics.width));
          line.setAttribute('y1', String(px));
          line.setAttribute('y2', String(px));
        }
        line.setAttribute('stroke', stroke);
        line.setAttribute('stroke-width', '1');
        guidesSvg.appendChild(line);

        if (dragGuide === g) {
          var badgeW = 78;
          var badgeH = 20;
          var bx = g.axis === 'x'
            ? Math.max(6, Math.min(metrics.frame.width - badgeW - 6, px + 6))
            : Math.max(6, Math.min(metrics.frame.width - badgeW - 6, metrics.left + 8));
          var by = g.axis === 'x'
            ? Math.max(6, Math.min(metrics.frame.height - badgeH - 6, metrics.top + 8))
            : Math.max(6, Math.min(metrics.frame.height - badgeH - 6, px + 6));
          var bg = document.createElementNS(SVG_NS, 'rect');
          bg.setAttribute('x', String(bx));
          bg.setAttribute('y', String(by));
          bg.setAttribute('width', String(badgeW));
          bg.setAttribute('height', String(badgeH));
          bg.setAttribute('rx', '5');
          bg.setAttribute('fill', pillBg);
          var txt = document.createElementNS(SVG_NS, 'text');
          txt.setAttribute('x', String(bx + 7));
          txt.setAttribute('y', String(by + 14));
          txt.setAttribute('fill', pillFg);
          txt.setAttribute('font-size', '11');
          txt.setAttribute('font-family', 'system-ui, -apple-system, sans-serif');
          txt.textContent = (g.axis === 'x' ? 'X ' : 'Y ') + Math.round(g.pos) + ' px';
          guidesSvg.appendChild(bg);
          guidesSvg.appendChild(txt);
        }
      });
    }

    function drawRulers(force) {
      holder.hidden = !rulersEnabled;
      docEl.classList.toggle('ui-rulers-on', rulersEnabled);
      if (rulerBtn) {
        rulerBtn.classList.toggle('active', rulersEnabled);
        rulerBtn.setAttribute('aria-pressed', String(rulersEnabled));
      }
      var api = root.UrhoxPreview;
      if (api && api.currentPath !== lastDocPath) {
        lastDocPath = api.currentPath;
        userGuides = [];
      }
      if (!rulersEnabled) return;

      var metrics = getArtboardMetrics();
      if (!metrics) {
        rulerX.hidden = true;
        rulerY.hidden = true;
        renderGuides(null);
        return;
      }

      var dpr = window.devicePixelRatio || 1;
      var light = docEl.dataset.theme === 'light';
      var tickColor = light ? 'rgba(15, 23, 42, 0.42)' : 'rgba(255, 255, 255, 0.36)';
      var textColor = light ? 'rgba(15, 23, 42, 0.62)' : 'rgba(236, 238, 242, 0.62)';
      var steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

      [rulerX, rulerY].forEach(function (bar, axis) {
        var length = axis ? metrics.height : metrics.width;
        var units = axis ? metrics.designH : metrics.designW;
        var scale = length / units;
        var start = axis ? metrics.top : metrics.left;
        var available = axis ? metrics.frame.height : metrics.frame.width;
        var size = Math.max(0, Math.min(available, start + length) - Math.max(0, start));
        if (size < 20 || !Number.isFinite(scale) || scale <= 0) {
          bar.hidden = true;
          return;
        }
        bar.hidden = false;
        var offset = Math.max(0, -start);
        var left = axis ? Math.max(4, metrics.left - 22) : Math.max(0, start);
        var top = axis ? Math.max(0, start) : Math.max(4, metrics.top - 22);
        var w = axis ? 19 : size;
        var h = axis ? size : 19;
        var key = [
          Math.round(length * 10),
          units,
          Math.round(size * 10),
          Math.round(offset * 10),
          dpr,
          Math.round(left),
          Math.round(top),
          light ? 'l' : 'd',
        ].join(':');
        if (!force && bar.dataset.layout === key) return;
        bar.dataset.layout = key;
        bar.style.left = left + 'px';
        bar.style.top = top + 'px';
        bar.style.width = w + 'px';
        bar.style.height = h + 'px';
        bar.width = Math.ceil(w * dpr);
        bar.height = Math.ceil(h * dpr);
        var ctx = bar.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        if (axis) {
          ctx.translate(19, 0);
          ctx.rotate(Math.PI / 2);
        }
        var step = 2000;
        for (var i = 0; i < steps.length; i++) {
          if (steps[i] * scale >= 9) {
            step = steps[i];
            break;
          }
        }
        ctx.font = '10px system-ui, -apple-system, sans-serif';
        var first = Math.max(0, Math.floor(offset / scale / step) * step);
        var maxVisible = Math.min(units, Math.ceil((offset + size) / scale));
        for (var n = first; n <= maxVisible; n += step) {
          var pos = Math.round(n * scale - offset);
          var major = n % (5 * step) === 0;
          ctx.fillStyle = tickColor;
          ctx.fillRect(pos, major ? 11 : 15, 1, major ? 8 : 4);
          if (major) {
            var labelStr = String(n);
            var labelW = ctx.measureText(labelStr).width;
            if (pos + 3 + labelW <= size - 1) {
              ctx.fillStyle = textColor;
              ctx.fillText(labelStr, pos + 3, 10);
            }
          }
        }
      });

      renderGuides(metrics);
    }

    function clearGuides() {
      if (!userGuides.length) return;
      userGuides = [];
      renderGuides(getArtboardMetrics());
    }

    function toggleRulers() {
      rulersEnabled = !rulersEnabled;
      try {
        localStorage.setItem(STORAGE_KEY, rulersEnabled ? '1' : '0');
      } catch (_) {}
      drawRulers(true);
      if (root.UrhoxView && root.UrhoxView.getView && root.UrhoxView.setView) {
        root.UrhoxView.setView(root.UrhoxView.getView());
      }
    }

    if (rulerBtn) rulerBtn.addEventListener('click', toggleRulers);

    [rulerX, rulerY].forEach(function (bar, axis) {
      // Top ruler (axis=0) pulls horizontal guide (y); Left ruler (axis=1) pulls vertical guide (x)
      var guideAxis = axis ? 'x' : 'y';
      bar.addEventListener('dblclick', function (event) {
        event.preventDefault();
        event.stopPropagation();
        clearGuides();
      });
      bar.addEventListener('contextmenu', function (event) {
        event.preventDefault();
        event.stopPropagation();
        var metrics = getArtboardMetrics();
        if (!metrics) return;
        var cursorPx = axis ? event.clientY - metrics.frame.top : event.clientX - metrics.frame.left;
        var hitIdx = -1;
        var bestDist = 12;
        userGuides.forEach(function (g, idx) {
          if (g.axis !== (axis ? 'y' : 'x')) return;
          var gPx =
            g.axis === 'x'
              ? metrics.left + (g.pos / metrics.designW) * metrics.width
              : metrics.top + (g.pos / metrics.designH) * metrics.height;
          var dist = Math.abs(gPx - cursorPx);
          if (dist < bestDist) {
            bestDist = dist;
            hitIdx = idx;
          }
        });
        if (hitIdx >= 0) {
          userGuides.splice(hitIdx, 1);
          renderGuides(metrics);
        }
      });
      bar.addEventListener('pointerdown', function (event) {
        if (event.button === 2) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.button !== 0) return;
        var metrics = getArtboardMetrics();
        if (!metrics) return;
        event.preventDefault();
        event.stopPropagation();
        var guide = { axis: guideAxis, pos: 0 };
        userGuides.push(guide);
        dragGuide = guide;
        if (typeof bar.setPointerCapture === 'function') {
          try {
            bar.setPointerCapture(event.pointerId);
          } catch (_) {}
        }
        function updateFromEvent(ev) {
          var m = getArtboardMetrics();
          if (!m) return;
          var val =
            guideAxis === 'x'
              ? ((ev.clientX - m.frame.left - m.left) / m.width) * m.designW
              : ((ev.clientY - m.frame.top - m.top) / m.height) * m.designH;
          guide.pos = Math.round(val);
          renderGuides(m);
        }
        function finish(ev, cancelled) {
          bar.removeEventListener('pointermove', onMove);
          bar.removeEventListener('pointerup', onUp);
          bar.removeEventListener('pointercancel', onCancel);
          if (typeof bar.releasePointerCapture === 'function') {
            try {
              bar.releasePointerCapture(event.pointerId);
            } catch (_) {}
          }
          var m = getArtboardMetrics();
          var limit = m ? (guideAxis === 'x' ? m.designW : m.designH) : 0;
          var invalid =
            cancelled ||
            !m ||
            guide.pos <= 0 ||
            guide.pos >= limit ||
            userGuides.some(function (other) {
              return other !== guide && other.axis === guideAxis && other.pos === guide.pos;
            });
          if (invalid) {
            var i = userGuides.indexOf(guide);
            if (i >= 0) userGuides.splice(i, 1);
          }
          dragGuide = null;
          renderGuides(m);
        }
        function onMove(ev) {
          if (ev.pointerId !== event.pointerId) return;
          updateFromEvent(ev);
        }
        function onUp(ev) {
          if (ev.pointerId !== event.pointerId) return;
          updateFromEvent(ev);
          finish(ev, false);
        }
        function onCancel(ev) {
          if (ev.pointerId !== event.pointerId) return;
          finish(ev, true);
        }
        updateFromEvent(event);
        bar.addEventListener('pointermove', onMove);
        bar.addEventListener('pointerup', onUp);
        bar.addEventListener('pointercancel', onCancel);
      });
    });

    document.addEventListener('keydown', function (event) {
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      if ((event.key || '').toLowerCase() !== 'r') return;
      var t = event.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      event.preventDefault();
      toggleRulers();
    });

    new MutationObserver(function () {
      drawRulers(true);
    }).observe(docEl, { attributes: true, attributeFilter: ['data-theme'] });

    window.addEventListener('resize', function () {
      drawRulers(false);
    });
    window.addEventListener('urhox:documentchange', function () {
      requestAnimationFrame(function () {
        drawRulers(false);
      });
    });

    syncRulersFn = function () {
      drawRulers(false);
    };
    drawRulers(true);
  })();

  root.UrhoxChrome = {
    active: true,
    previewViewport: previewViewport,
    syncRulers: function () {
      if (syncRulersFn) syncRulersFn();
    },
    getGuides: function () {
      return docEl.classList.contains('ui-rulers-on') ? userGuides.slice() : [];
    },
    showSidebarTab: function (tab) {
      if (setSidebarTabFn) setSidebarTabFn(tab);
      if (tab === 'assets') {
        var leftToggle = document.querySelector('.split-toggle[data-toggle="left"]');
        if (leftToggle && leftToggle.getAttribute('aria-expanded') === 'false') leftToggle.click();
      }
    },
    getSidebarTab: function () {
      return activeSidebarTab;
    },
  };
})(window);
