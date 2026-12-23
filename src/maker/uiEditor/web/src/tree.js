// tree.js
// 用途：左侧 UI 节点树。保留 .tree-vis 原生复选框契约（CSS 绘制眼睛图标），叠加彩色类型 SVG 图标、文案优先、过滤与快捷操作。
(function (root) {
  "use strict";
  var draggingKey = null;

  var TYPE_ICONS = {
    Panel: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M2.5 6.5h11"/></svg>',
    SafeAreaView: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><rect x="4.8" y="4.8" width="6.4" height="6.4" rx="1" stroke-dasharray="2 1.5"/></svg>',
    ScrollView: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M11 5.5v5"/></svg>',
    Button: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="12" height="8" rx="3"/><path d="M5.5 8h5"/></svg>',
    Label: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 4.5V3h9v1.5M8 3v10M6 13h4"/></svg>',
    Image: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M2.5 11.5l3.5-4 3 3.2 1.8-1.8 2.7 2.6"/><circle cx="10.6" cy="5.8" r="0.8" fill="currentColor" stroke="none"/></svg>',
    NanoVG: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2l5.5 6L8 14 2.5 8z"/></svg>',
  };

  var LOCK_ICON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.8"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/></svg>';
  var UNLOCK_ICON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.8"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 4.6-1.3"/></svg>';
  var PLUS_ICON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>';
  var CLOSE_ICON = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';

  function isTransparentShell(node) {
    if (!node || node.type !== "Panel") return false;
    var hasBg = !!(
      node.backgroundImage ||
      (node.backgroundColor &&
        node.backgroundColor !== "transparent" &&
        node.backgroundColor !== "rgba(0,0,0,0)" &&
        node.backgroundColor !== "#00000000")
    );
    var hasBorder = Number(node.borderWidth) > 0;
    var hasText = typeof node.text === "string" && node.text.trim().length > 0;
    return !hasBg && !hasBorder && !hasText && Array.isArray(node.children) && node.children.length > 0;
  }

  function nodeLabel(node) {
    var typeName = node.type || "Node";
    var name = node.id || "";
    var extra = typeof node.text === "string" ? node.text.trim() : "";
    return { typeName: typeName, name: name, extra: extra };
  }

  function firstRenderedChild(node, opts, inheritedHidden) {
    var list = Array.isArray(node && node.children) ? node.children : [];
    for (var i = 0; i < list.length; i++) {
      var child = list[i];
      if (opts.searching) {
        if (opts.searchVisible.has(child)) return child;
        continue;
      }
      var hidden = inheritedHidden || child.visible === false;
      if (opts.onlyVisible && hidden) continue;
      if (opts.hideShells && isTransparentShell(child)) {
        var nested = firstRenderedChild(child, opts, hidden);
        if (nested) return nested;
        continue;
      }
      return child;
    }
    return null;
  }

  function renderNode(container, node, depth, opts, parent, inheritedHidden, inheritedLocked, visibleParent) {
    if (opts.searching && !opts.searchVisible.has(node)) return;
    var hiddenSelf = node.visible === false;
    var hidden = inheritedHidden || hiddenSelf;
    if (opts.onlyVisible && hidden && !opts.searching) return;

    var children = Array.isArray(node.children) ? node.children : [];
    var shell = parent && isTransparentShell(node);
    if (opts.hideShells && shell && !opts.searching) {
      var lockedThrough = inheritedLocked || !!node.locked;
      for (var s = 0; s < children.length; s++) {
        renderNode(container, children[s], depth, opts, node, hidden, lockedThrough, visibleParent);
      }
      return;
    }

    var key = opts.nodeKey(node);
    var collapsed = !opts.searching && !!opts.collapsed[key];
    var selected = (opts.selectedNodes || []).indexOf(node) >= 0;
    var lockedSelf = !!node.locked;
    var locked = inheritedLocked || lockedSelf;

    var row = document.createElement("div");
    row.setAttribute("role", "treeitem");
    row.setAttribute("aria-level", depth + 1);
    row.setAttribute("aria-selected", String(selected));
    if (children.length) row.setAttribute("aria-expanded", String(!collapsed));
    row.tabIndex = 0;
    row.dataset.nodeKey = key;

    var label = nodeLabel(node);
    row.title = [label.typeName, label.name, label.extra, inheritedHidden ? "父节点已隐藏" : "",
      inheritedLocked ? "父节点已锁定" : ""].filter(Boolean).join(" · ");
    row.className = "tree-row" + (selected ? " selected" : "") + (hidden ? " hidden-node" : "") + (shell ? " shell-node" : "");
    row.classList.toggle("search-match", !!opts.searching && opts.searchMatches.has(node));
    var modified = !!opts.modifiedNodes && opts.modifiedNodes.has(key);
    row.classList.toggle("modified-node", modified);
    row.style.setProperty("--tree-depth", String(depth));

    // Keep native checkbox .tree-vis for Web & accessibility parity (CSS renders Lucide eye mask)
    var vis = document.createElement("input");
    vis.type = "checkbox";
    vis.className = "tree-vis";
    vis.checked = node.visible !== false;
    vis.title = vis.checked ? "隐藏节点及子节点" : "显示节点及子节点";
    vis.setAttribute("aria-label", vis.title);
    vis.addEventListener("click", function (event) { event.stopPropagation(); });
    vis.addEventListener("change", function (event) {
      event.stopPropagation();
      opts.onVisible(node, vis.checked);
    });
    row.appendChild(vis);

    var toggle = document.createElement(children.length ? "button" : "span");
    toggle.className = "tree-toggle";
    toggle.textContent = children.length ? (collapsed ? "▸" : "▾") : "";
    if (children.length) {
      toggle.type = "button";
      toggle.disabled = opts.searching;
      toggle.title = (collapsed ? "展开 " : "折叠 ") + (node.id || node.type);
      toggle.setAttribute("aria-label", toggle.title);
    }
    row.appendChild(toggle);

    var typeEl = document.createElement("span");
    typeEl.className = "tree-type";
    typeEl.dataset.type = label.typeName;
    typeEl.title = label.typeName;
    typeEl.innerHTML = TYPE_ICONS[label.typeName] || TYPE_ICONS.Panel;
    row.appendChild(typeEl);

    var primaryText = label.extra && !children.length ? label.extra : (label.name || label.typeName);
    var secondaryText = primaryText === label.extra ? label.name : label.extra;

    var idEl = document.createElement("span");
    idEl.className = "tree-id";
    idEl.title = modified ? "有未保存的修改" : "";
    window.UrhoxUiTools.highlight(idEl, primaryText, opts.query || "");
    row.appendChild(idEl);

    if (secondaryText && secondaryText !== primaryText) {
      var extraEl = document.createElement("span");
      extraEl.className = "tree-text";
      window.UrhoxUiTools.highlight(extraEl, secondaryText, opts.query || "");
      row.appendChild(extraEl);
    }

    var actions = document.createElement("span");
    actions.className = "tree-actions";
    if (modified) {
      var dot = document.createElement("span");
      dot.className = "tree-dirty-dot";
      dot.title = "有未保存的修改";
      actions.appendChild(dot);
    }
    if (opts.onAdd) {
      var add = document.createElement("button");
      add.type = "button";
      add.className = "tree-add";
      add.innerHTML = PLUS_ICON;
      add.title = "添加子节点";
      add.setAttribute("aria-label", add.title);
      add.dataset.action = "add";
      add.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        opts.onAdd(node);
      });
      actions.appendChild(add);
    }
    if (opts.onLock) {
      var lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = "tree-add tree-lock-btn" + (locked ? " active" : "");
      lockBtn.innerHTML = locked ? LOCK_ICON : UNLOCK_ICON;
      lockBtn.title = inheritedLocked ? "父节点已锁定" : lockedSelf ? "解锁节点" : "锁定节点";
      lockBtn.setAttribute("aria-label", lockBtn.title);
      lockBtn.disabled = !!inheritedLocked;
      lockBtn.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (!inheritedLocked) opts.onLock(node, !lockedSelf);
      });
      actions.appendChild(lockBtn);
    } else if (locked) {
      var lock = document.createElement("span");
      lock.className = "tree-lock";
      lock.innerHTML = LOCK_ICON;
      lock.title = inheritedLocked ? "父节点已锁定" : "已锁定";
      actions.appendChild(lock);
    }
    if (opts.onDelete && parent) {
      var del = document.createElement("button");
      del.type = "button";
      del.className = "tree-add";
      del.innerHTML = CLOSE_ICON;
      del.title = "删除节点";
      del.setAttribute("aria-label", del.title);
      del.dataset.action = "delete";
      del.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        opts.onDelete(node);
      });
      actions.appendChild(del);
    }
    row.appendChild(actions);

    toggle.addEventListener("click", function (event) {
      event.stopPropagation();
      if (children.length && !opts.searching) {
        opts.onToggle(key);
        focusKey(key);
      }
    });
    row.addEventListener("click", function (event) {
      event.preventDefault();
      opts.onSelect(node, event.shiftKey || event.metaKey || event.ctrlKey);
      focusKey(key);
    });
    row.addEventListener("dblclick", function (event) {
      if (children.length && !opts.searching) {
        event.stopPropagation();
        opts.onToggle(key);
        focusKey(key);
      }
    });
    row.addEventListener("contextmenu", function (event) {
      if (!root.UrhoxContextMenu) return;
      event.preventDefault();
      event.stopPropagation();
      root.UrhoxContextMenu.nodes([node], event.clientX, event.clientY);
    });
    function focusKey(targetKey) {
      var found = Array.from(container.children).find(function (el) { return el.dataset.nodeKey === targetKey; });
      if (found) found.focus();
    }
    row.addEventListener("keydown", function (event) {
      if (event.target !== row) {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (["Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].indexOf(event.key) < 0) return;
      event.preventDefault();
      event.stopPropagation();
      var rows = Array.from(container.children);
      var at = rows.indexOf(row);
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        var nextRow = rows[at + (event.key === "ArrowUp" ? -1 : 1)];
        if (nextRow) nextRow.click();
        if (nextRow) focusKey(nextRow.dataset.nodeKey);
      } else if (!opts.searching && ((event.key === "ArrowRight" && children.length && collapsed) ||
          (event.key === "ArrowLeft" && children.length && !collapsed))) {
        opts.onToggle(key);
        focusKey(key);
      } else if (event.key === "ArrowLeft" && (visibleParent || parent)) {
        var up = visibleParent || parent;
        opts.onSelect(up, false);
        focusKey(opts.nodeKey(up));
      } else if (event.key === "ArrowRight" && children.length) {
        var child = firstRenderedChild(node, opts, hidden);
        if (child) { opts.onSelect(child, false); focusKey(opts.nodeKey(child)); }
      } else {
        opts.onSelect(node, event.shiftKey);
        focusKey(key);
      }
    });

    row.draggable = !!parent && !locked;
    row.addEventListener("dragstart", function (event) {
      if (!row.draggable) { event.preventDefault(); return; }
      draggingKey = key;
      event.dataTransfer.setData("application/x-urhox-node", key);
      event.dataTransfer.effectAllowed = "move";
    });
    function clearDrop() {
      row.classList.remove("drop-target", "drop-before", "drop-after");
    }
    function dropInfo(event) {
      var rect = row.getBoundingClientRect();
      var ratio = (event.clientY - rect.top) / rect.height;
      if (parent && ratio < 0.25) return { parent: parent, index: parent.children.indexOf(node), mode: "drop-before" };
      if (parent && ratio > 0.75) return { parent: parent, index: parent.children.indexOf(node) + 1, mode: "drop-after" };
      return { parent: node, mode: "drop-target" };
    }
    function showDrop(event) {
      clearDrop();
      var info = dropInfo(event);
      if (!draggingKey || draggingKey === key || !opts.canReparent(draggingKey, info.parent)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      row.classList.add(info.mode);
    }
    row.addEventListener("dragenter", showDrop);
    row.addEventListener("dragover", showDrop);
    row.addEventListener("dragleave", clearDrop);
    row.addEventListener("dragend", function () {
      draggingKey = null;
      Array.from(container.children).forEach(function (el) {
        el.classList.remove("drop-target", "drop-before", "drop-after");
      });
    });
    row.addEventListener("drop", function (event) {
      event.preventDefault();
      event.stopPropagation();
      clearDrop();
      var source = event.dataTransfer.getData("application/x-urhox-node");
      var info = dropInfo(event);
      if (source && source !== key && opts.canReparent(source, info.parent)) {
        opts.onReparent(source, info.parent, info.index);
      }
      draggingKey = null;
    });

    container.appendChild(row);
    if (!collapsed) {
      for (var i = 0; i < children.length; i++) {
        renderNode(container, children[i], depth + 1, opts, node, hidden, locked, node);
      }
    }
  }

  root.UrhoxTree = {
    render: function (container, rootNode, opts) {
      if (!container) return;
      container.setAttribute("role", "tree");
      container.setAttribute("aria-label", "UI 节点");
      container.setAttribute("aria-multiselectable", "true");
      container.innerHTML = "";
      if (!rootNode) return;
      opts.searching = !!(opts.query || "").trim();
      opts.searchMatches = new Set();
      opts.searchVisible = new Set();
      if (opts.searching) {
        function scan(node) {
          var label = nodeLabel(node);
          var match = [label.name, label.typeName, label.extra].some(function (value) {
            return root.UrhoxUiTools.matchPositions(value, opts.query) !== null;
          });
          if (match) opts.searchMatches.add(node);
          var childMatch = false;
          (node.children || []).forEach(function (child) { if (scan(child)) childMatch = true; });
          if (match || childMatch) opts.searchVisible.add(node);
          return match || childMatch;
        }
        scan(rootNode);
      }
      renderNode(container, rootNode, 0, opts, null, false, false, null);
      if (opts.searching && !opts.searchMatches.size) {
        var empty = document.createElement("p"); empty.className = "muted tree-empty";
        empty.textContent = "没有匹配的节点"; container.appendChild(empty);
      } else if (!container.children.length) {
        var filteredEmpty = document.createElement("p"); filteredEmpty.className = "muted tree-empty";
        filteredEmpty.textContent = "当前筛选下暂无节点"; container.appendChild(filteredEmpty);
      }
      return Array.from(opts.searchMatches);
    },
    nodeLabel: nodeLabel,
  };
})(window);
