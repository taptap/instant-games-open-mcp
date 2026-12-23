// tree.js
// 用途：左侧 UI 节点树。Figma / 精调台风格：语义图标、文案优先、行尾 hover 显隐与锁定工具。
(function (root) {
  "use strict";
  var draggingKey = null;

  var TYPE_ICONS = {
    Panel: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M2.5 6.5h11"/></svg>',
    Button: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="12" height="8" rx="3"/><path d="M5.5 8h5"/></svg>',
    Label: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 4.5V3h9v1.5M8 3v10M6 13h4"/></svg>',
    Image: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M2.5 11.5l3.5-4 3 3.2 1.8-1.8 2.7 2.6"/><circle cx="10.6" cy="5.8" r="0.8" fill="currentColor" stroke="none"/></svg>',
    NanoVG: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2l5.5 6L8 14 2.5 8z"/></svg>',
  };

  var TOOL_ICONS = {
    eye: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4z"/><circle cx="8" cy="8" r="1.8"/></svg>',
    eyeOff: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2l12 12M6.7 4.2A6.6 6.6 0 0 1 8 4c4.1 0 6.5 4 6.5 4a11 11 0 0 1-2.2 2.6M4.2 5.7A11 11 0 0 0 1.5 8s2.4 4 6.5 4c.9 0 1.7-.2 2.4-.5"/></svg>',
    locked: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.8"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7"/></svg>',
    unlocked: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.8"/><path d="M5.5 7V5.2a2.5 2.5 0 0 1 4.6-1.3"/></svg>',
    plus: '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>',
    close: '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>',
  };

  function iconMarkup(map, key, fallback) {
    return map[key] || map[fallback] || "";
  }

  function isTransparentShell(node) {
    if (!node || node.type !== "Panel") return false;
    var hasBg = !!(node.backgroundImage || (node.backgroundColor && node.backgroundColor !== "transparent" && node.backgroundColor !== "rgba(0,0,0,0)" && node.backgroundColor !== "#00000000"));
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

    var toggle = document.createElement(children.length ? "button" : "span");
    toggle.className = "tree-toggle";
    toggle.style.marginLeft = Math.min(depth * 12, 72) + "px";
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
    typeEl.innerHTML = iconMarkup(TYPE_ICONS, label.typeName, "Panel");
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
      add.className = "tree-tool-btn tree-add";
      add.innerHTML = TOOL_ICONS.plus;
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
    if (opts.onDelete && parent) {
      var del = document.createElement("button");
      del.type = "button";
      del.className = "tree-tool-btn tree-add";
      del.innerHTML = TOOL_ICONS.close;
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
    if (opts.onLocked) {
      var lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = "tree-tool-btn tree-lock-btn" + (locked ? " active" : "");
      lockBtn.innerHTML = locked ? TOOL_ICONS.locked : TOOL_ICONS.unlocked;
      lockBtn.disabled = inheritedLocked && !lockedSelf;
      lockBtn.title = inheritedLocked ? "父节点已锁定" : (lockedSelf ? "已锁定（点击解锁）" : "锁定节点");
      lockBtn.setAttribute("aria-label", lockBtn.title);
      lockBtn.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        if (!lockBtn.disabled) opts.onLocked(node, !lockedSelf);
      });
      actions.appendChild(lockBtn);
    }
    if (opts.onVisible) {
      var visBtn = document.createElement("button");
      visBtn.type = "button";
      visBtn.className = "tree-tool-btn tree-vis-btn" + (hiddenSelf ? " active" : "");
      visBtn.innerHTML = hidden ? TOOL_ICONS.eyeOff : TOOL_ICONS.eye;
      visBtn.title = hiddenSelf ? "显示节点" : "隐藏节点";
      visBtn.setAttribute("aria-label", visBtn.title);
      visBtn.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        opts.onVisible(node, hiddenSelf);
      });
      actions.appendChild(visBtn);
    }
    row.appendChild(actions);

    row.addEventListener("click", function (event) {
      event.preventDefault();
      if (event.target === toggle && children.length) {
        opts.onToggle(key);
        focusKey(key);
        return;
      }
      opts.onSelect(node, event.shiftKey);
      focusKey(key);
    });
    row.addEventListener("contextmenu", function (event) {
      if (!root.UrhoxContextMenu) return;
      event.preventDefault();
      event.stopPropagation();
      root.UrhoxContextMenu.nodes([node], event.clientX, event.clientY);
    });
    function focusKey(nextKey) {
      var nextRow = Array.from(container.children).find(function (el) { return el.dataset.nodeKey === nextKey; });
      if (nextRow) nextRow.focus();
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
      } else if (!opts.searching && ((event.key === "ArrowRight" && firstRenderedChild(node, opts, hidden) && collapsed) ||
          (event.key === "ArrowLeft" && firstRenderedChild(node, opts, hidden) && !collapsed))) {
        opts.onToggle(key);
        focusKey(key);
      } else if (event.key === "ArrowLeft" && visibleParent) {
        opts.onSelect(visibleParent, false);
        focusKey(opts.nodeKey(visibleParent));
      } else if (event.key === "ArrowRight") {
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
      for (var i = 0; i < children.length; i++) renderNode(container, children[i], depth + 1, opts, node, hidden, locked, node);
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
      renderNode(container, rootNode, 0, opts);
      if (opts.searching && !opts.searchMatches.size) {
        var empty = document.createElement("p");
        empty.className = "muted";
        empty.style.padding = "12px 10px";
        empty.textContent = "没有匹配的节点";
        container.appendChild(empty);
      }
      return Array.from(opts.searchMatches);
    },
    nodeLabel: nodeLabel,
  };
})(window);
