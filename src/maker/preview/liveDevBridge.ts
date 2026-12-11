import { createHash } from 'node:crypto';

export const LIVE_DEV_BRIDGE_MODULE = '__maker_live_dev_bridge';
export const LIVE_DEV_BRIDGE_FILE = LIVE_DEV_BRIDGE_MODULE + '.lua';
export const LIVE_DEV_ENTRY_FILE = '__maker_live_dev_entry.lua';

/**
 * Runtime Lua bridge injected exclusively into .maker-preview/source/.build/live-dev/
 * during local interactive preview preparation (never touches original project files):
 *  1. Enables UI_INSPECTOR_ENABLED = true before project scripts load.
 *  2. Auto-attaches built-in UI.Inspector (F9) on desktop & Web Runtime when urhox-libs/UI is used.
 *  3. Exchanges UI tree snapshots, live SetStyle + Pin Hook patches, freeze toggles, and
 *     in-place Lua/ui.json hot-reload commands via Emscripten MEMFS (/tmp/maker-live-*.json)
 *     on Web Runtime with sub-millisecond latency and zero HTTP whitelist friction.
 */
export const MAKER_LIVE_DEV_BRIDGE_LUA = String.raw`-- Maker MCP Local Preview Live Dev Bridge (temporary preview layer only; never committed)
local Bridge = {}

local CMD_PATH = "maker-live-cmd.json"
local TREE_PATH = "maker-live-tree.json"

local state = {
    started = false,
    inspectorInited = false,
    externalMode = false,
    savedHotkey = nil,
    frozen = false,
    lastCmdId = 0,
    elapsed = 0,
    treeElapsed = 0,
    pollInterval = 0.04,
    treeInterval = 0.16,
    revision = 0,
    nextWidgetId = 0,
    widgetById = {},
    pinHooksInstalled = false,
    applyingPin = false,
    hotReloadEvents = {},
    isWeb = nil,
    requireHooked = false,
    loadedModules = {},
}

local cjson = rawget(_G, "cjson")
if type(cjson) ~= "table" then
    local ok, mod = pcall(require, "cjson")
    if ok and type(mod) == "table" then cjson = mod end
end

local function detectWeb()
    if state.isWeb ~= nil then return state.isWeb end
    local ok, platform = pcall(function()
        return GetPlatform and GetPlatform() or ""
    end)
    if ok and type(platform) == "string" and platform:lower():find("web", 1, true) then
        state.isWeb = true
        return true
    end
    state.isWeb = false
    return false
end

local function closeUrhoFile(file)
    if file then pcall(function() file:Close() end) end
end

local function readText(filepath)
    if File and FILE_READ then
        local okOpen, f = pcall(function() return File(filepath, FILE_READ) end)
        if not okOpen or not f then return nil end
        local isOpen = false
        pcall(function() isOpen = f:IsOpen() == true end)
        if not isOpen then closeUrhoFile(f); return nil end
        local okRead, content = pcall(function() return f:ReadString() end)
        closeUrhoFile(f)
        if okRead and type(content) == "string" then
            return content
        end
        return nil
    end
    if type(io) == "table" and type(io.open) == "function" then
        local f = io.open("/tmp/" .. filepath, "rb")
        if not f then return nil end
        local ok, content = pcall(function() return f:read("*a") end)
        pcall(function() f:close() end)
        if ok and type(content) == "string" then return content end
    end
    return nil
end

local function writeText(filepath, content)
    if File and FILE_WRITE then
        local okOpen, f = pcall(function() return File(filepath, FILE_WRITE) end)
        if okOpen and f then
            local isOpen = false
            pcall(function() isOpen = f:IsOpen() == true end)
            if isOpen then
                local okWrite = pcall(function()
                    f:WriteString(content)
                    f:Flush()
                end)
                closeUrhoFile(f)
                if okWrite then return true end
            else
                closeUrhoFile(f)
            end
        end
    end
    if type(io) == "table" and type(io.open) == "function" then
        local f = io.open("/tmp/" .. filepath, "wb")
        if not f then return false end
        local ok = pcall(function() f:write(content) end)
        pcall(function() f:close() end)
        return ok
    end
    return false
end

local function pushHotReloadEvent(ev)
    ev.id = (#state.hotReloadEvents > 0 and (state.hotReloadEvents[#state.hotReloadEvents].id + 1)) or 1
    ev.time = (type(os) == "table" and type(os.clock) == "function") and os.clock() or 0
    state.hotReloadEvents[#state.hotReloadEvents + 1] = ev
    if #state.hotReloadEvents > 20 then
        table.remove(state.hotReloadEvents, 1)
    end
end

local function getUIModule()
    if state.uiModule ~= nil then
        return state.uiModule or nil
    end
    for _, key in ipairs({ "urhox-libs/UI", "urhox-libs.UI", "urhox-libs/UI/init", "urhox-libs/UI/Core/UI" }) do
        local loaded = package.loaded[key]
        if type(loaded) == "table" and type(rawget(loaded, "GetRoot")) == "function" then
            state.uiModule = loaded
            return loaded
        end
    end
    for _, loaded in pairs(package.loaded) do
        if type(loaded) == "table"
            and type(rawget(loaded, "GetRoot")) == "function"
            and type(rawget(loaded, "SetRoot")) == "function"
        then
            state.uiModule = loaded
            return loaded
        end
    end
    -- UrhoX custom require cache may not expose urhox-libs/UI directly in package.loaded;
    -- requiring urhox-libs/UI is passive (no NanoVG/events initialized until game calls UI.Init).
    local ok, mod = pcall(require, "urhox-libs/UI")
    if ok and type(mod) == "table" and type(mod.GetRoot) == "function" then
        state.uiModule = mod
        return mod
    end
    state.uiModule = false
    return nil
end

local function getInspectorModule()
    local UI = getUIModule()
    if UI and type(UI.Inspector) == "table" then return UI.Inspector end
    for _, key in ipairs({ "urhox-libs/UI/Core/UIInspector", "urhox-libs.UI.Core.UIInspector", "urhox-libs/UI/Core/UIInspector/init" }) do
        local loaded = package.loaded[key]
        if type(loaded) == "table" and type(rawget(loaded, "Init")) == "function" then return loaded end
    end
    for k, loaded in pairs(package.loaded) do
        if type(k) == "string" and k:find("UIInspector", 1, true) and not k:find("Context", 1, true)
            and type(loaded) == "table" and type(rawget(loaded, "Init")) == "function"
        then
            return loaded
        end
    end
    return nil
end

local function getInspectorContext()
    for _, key in ipairs({ "urhox-libs/UI/Core/UIInspector/Context", "urhox-libs.UI.Core.UIInspector.Context" }) do
        local loaded = package.loaded[key]
        if type(loaded) == "table" then return loaded end
    end
    for k, loaded in pairs(package.loaded) do
        if type(k) == "string" and k:find("UIInspector", 1, true) and k:find("Context", 1, true)
            and type(loaded) == "table"
        then
            return loaded
        end
    end
    return nil
end

local function ensureBuiltInInspector()
    if state.inspectorInited then return end
    local UI = getUIModule()
    if not UI or type(UI.GetRoot) ~= "function" then return end
    local root = UI.GetRoot()
    if not root then return end
    local Inspector = getInspectorModule()
    if not Inspector or type(Inspector.Init) ~= "function" then return end
    local ctx = getInspectorContext()
    if ctx and ctx.uiModule ~= nil then
        state.inspectorInited = true
        return
    end
    local ok = pcall(function()
        Inspector.Init(UI, { hotkey = rawget(_G, "KEY_F9") or 1073741890 })
    end)
    if ok then
        state.inspectorInited = true
        print("[MakerLiveDev] Built-in UIInspector enabled (press F9 to inspect/edit UI)")
    end
end

local function setExternalMode(enabled)
    state.externalMode = enabled == true
    local Inspector = getInspectorModule()
    local ctx = getInspectorContext()
    if state.externalMode then
        if Inspector and type(Inspector.IsActive) == "function" and Inspector.IsActive() then
            pcall(function() Inspector.Exit() end)
        end
        if ctx and ctx.HOTKEY ~= nil then
            state.savedHotkey = ctx.HOTKEY
            ctx.HOTKEY = nil
        end
    else
        if ctx and state.savedHotkey ~= nil then
            ctx.HOTKEY = state.savedHotkey
            state.savedHotkey = nil
        end
        if state.frozen then
            local UI = getUIModule()
            if UI and UI.EnableAutoEventsUpdate then pcall(UI.EnableAutoEventsUpdate) end
            state.frozen = false
        end
    end
end

local function setFrozen(frozen)
    local nextFrozen = frozen == true
    if nextFrozen == state.frozen then return end
    local UI = getUIModule()
    if nextFrozen then
        if UI and UI.DisableAutoEventsUpdate then pcall(UI.DisableAutoEventsUpdate) end
    else
        if UI and UI.EnableAutoEventsUpdate then pcall(UI.EnableAutoEventsUpdate) end
    end
    state.frozen = nextFrozen
end

local function safeValue(value, depth, seen)
    local t = type(value)
    if t == "nil" or t == "boolean" or t == "string" then return value end
    if t == "number" then
        if value ~= value or value == math.huge or value == -math.huge then return nil end
        return value
    end
    if t ~= "table" or depth > 3 or seen[value] then return nil end
    seen[value] = true
    local isArray = (#value > 0)
    local out = {}
    local count = 0
    if isArray then
        for i = 1, math.min(#value, 16) do
            local v = safeValue(value[i], depth + 1, seen)
            if v ~= nil then out[#out + 1] = v end
        end
    else
        for k, v in pairs(value) do
            if type(k) == "string" and k:sub(1, 1) ~= "_" and k ~= "children" and k ~= "parent" then
                count = count + 1
                if count > 32 then break end
                local sv = safeValue(v, depth + 1, seen)
                if sv ~= nil then out[k] = sv end
            end
        end
    end
    seen[value] = nil
    return out
end

local function normalizeSourceFile(file)
    if type(file) ~= "string" then return "" end
    local s = file:gsub("^@", ""):gsub("\\", "/")
    local idx = s:find("scripts/", 1, true)
    if idx then return s:sub(idx) end
    return s
end

local function structuralChildren(widget)
    local list = {}
    local seen = {}
    local function add(items)
        if type(items) ~= "table" then return end
        for _, child in ipairs(items) do
            if type(child) == "table" and not seen[child] then
                seen[child] = true
                list[#list + 1] = child
            end
        end
    end
    local okR, rc = pcall(function()
        return widget.GetRenderChildren and widget:GetRenderChildren() or widget.children
    end)
    add(okR and rc or widget.children)
    add(widget.bodyChildren_)
    return list
end

local function widgetPath(widget)
    local explicit = widget.props and widget.props.id
    if type(explicit) == "string" and explicit ~= "" then return "id:" .. explicit end
    local segs = {}
    local cur = widget
    local guard = 0
    while cur and guard < 40 do
        guard = guard + 1
        if not cur.parent then
            segs[#segs + 1] = "root"
            break
        end
        local cid = cur.props and cur.props.id
        if type(cid) == "string" and cid ~= "" then
            segs[#segs + 1] = "id:" .. cid
        else
            local cls = tostring(cur._className or "Widget")
            local ord = 1
            local idx = 0
            for _, sibling in ipairs(structuralChildren(cur.parent)) do
                if tostring(sibling._className or "Widget") == cls then
                    idx = idx + 1
                    if sibling == cur then ord = idx; break end
                end
            end
            segs[#segs + 1] = cls .. "#" .. tostring(ord)
        end
        cur = cur.parent
    end
    local ordered = {}
    for i = #segs, 1, -1 do ordered[#ordered + 1] = segs[i] end
    return table.concat(ordered, "/")
end

local function widgetId(widget)
    if widget.__makerLiveId then return widget.__makerLiveId end
    state.nextWidgetId = state.nextWidgetId + 1
    local explicit = widget.props and widget.props.id
    if type(explicit) == "string" and explicit ~= "" then
        widget.__makerLiveId = "id:" .. explicit .. ":" .. tostring(state.nextWidgetId)
    else
        local src = normalizeSourceFile(widget._sourceFile or "runtime") .. ":" .. tostring(widget._sourceLine or 0)
        widget.__makerLiveId = src .. ":" .. tostring(widget._className or "Widget") .. ":" .. tostring(state.nextWidgetId)
    end
    return widget.__makerLiveId
end

local function reapplyPins(widget)
    if state.applyingPin or type(widget) ~= "table" or type(widget.__makerPins) ~= "table" then return end
    state.applyingPin = true
    pcall(function() widget:SetStyle(widget.__makerPins) end)
    local text = widget.__makerPins.text or widget.__makerPins.title
    if type(text) == "string" and type(widget.SetText) == "function" then
        pcall(function() widget:SetText(text) end)
    end
    state.applyingPin = false
end

local function installPinHooks()
    if state.pinHooksInstalled then return end
    local seen = {}
    local function wrapClass(cls)
        if type(cls) ~= "table" or seen[cls] or cls.__index ~= cls then return end
        seen[cls] = true
        for _, method in ipairs({ "SetStyle", "SetText" }) do
            local raw = rawget(cls, method)
            if type(raw) == "function" and not rawget(cls, "__makerPinHook_" .. method) then
                cls["__makerPinHook_" .. method] = true
                cls[method] = function(self, ...)
                    local res = raw(self, ...)
                    if not state.applyingPin and type(self) == "table" and self.__makerPins then
                        reapplyPins(self)
                    end
                    return res
                end
            end
        end
    end
    local UI = getUIModule()
    if UI then
        for _, v in pairs(UI) do wrapClass(v) end
    end
    for _, loaded in pairs(package.loaded) do
        if type(loaded) == "table" then wrapClass(loaded) end
    end
    state.pinHooksInstalled = true
end

local function applyWidgetPatch(widget, props, clearPin)
    if type(widget) ~= "table" or type(props) ~= "table" then return false, "invalid_target" end
    installPinHooks()
    if clearPin then
        widget.__makerPins = nil
    else
        widget.__makerPins = widget.__makerPins or {}
    end
    local style = {}
    for k, v in pairs(props) do
        if type(k) == "string" and k:sub(1, 1) ~= "$" and k ~= "children" then
            style[k] = v
            if not clearPin then widget.__makerPins[k] = v end
        end
    end
    state.applyingPin = true
    local ok, err = pcall(function() widget:SetStyle(style) end)
    if ok then
        local txt = style.text or style.title
        if type(txt) == "string" and type(widget.SetText) == "function" then
            pcall(function() widget:SetText(txt) end)
        end
    end
    state.applyingPin = false
    return ok, ok and nil or tostring(err)
end

local function snapshotWidget(widget, depth)
    if depth > 28 then return nil end
    local id = widgetId(widget)
    state.widgetById[id] = widget
    local props = {}
    local srcProps = widget.props or {}
    for _, key in ipairs({
        "id", "text", "title", "visible", "position",
        "left", "top", "right", "bottom", "width", "height",
        "minWidth", "minHeight", "maxWidth", "maxHeight",
        "opacity", "fontSize", "flexDirection", "justifyContent", "alignItems",
        "gap", "padding", "margin", "borderRadius", "backgroundColor", "color", "fontColor", "textColor"
    }) do
        if srcProps[key] ~= nil then
            props[key] = safeValue(srcProps[key], 0, {})
        end
    end
    local okL, layout = pcall(function() return widget:GetLayout() end)
    if okL and type(layout) == "table" then
        props["$layout"] = { x = layout.x or 0, y = layout.y or 0, w = layout.w or 0, h = layout.h or 0 }
    end
    local okS, screen = pcall(function()
        if widget.GetAbsoluteLayoutForHitTest then return widget:GetAbsoluteLayoutForHitTest() end
        if widget.GetAbsoluteLayout then return widget:GetAbsoluteLayout() end
        return nil
    end)
    if okS and type(screen) == "table" then
        props["$screen"] = { x = screen.x or 0, y = screen.y or 0, w = screen.w or 0, h = screen.h or 0 }
    end
    local pathStr = widgetPath(widget)
    props["$path"] = pathStr
    local children = {}
    for _, child in ipairs(structuralChildren(widget)) do
        local snap = snapshotWidget(child, depth + 1)
        if snap then children[#children + 1] = snap end
    end
    local label = (type(srcProps.id) == "string" and srcProps.id ~= "" and srcProps.id)
        or (type(srcProps.text) == "string" and srcProps.text ~= "" and srcProps.text:sub(1, 24))
        or (type(srcProps.title) == "string" and srcProps.title ~= "" and srcProps.title:sub(1, 24))
        or tostring(widget._className or "Widget")
    return {
        id = id,
        type = tostring(widget._className or "Widget"),
        name = label,
        path = pathStr,
        visible = srcProps.visible ~= false,
        props = props,
        source = {
            file = normalizeSourceFile(widget._sourceFile or ""),
            line = tonumber(widget._sourceLine) or 0,
        },
        children = children,
    }
end

local function writeTreeSnapshot()
    if not cjson then return end
    local UI = getUIModule()
    local root = UI and UI.GetRoot and UI.GetRoot() or nil
    local scale = 1
    if UI and UI.GetScale then
        local okS, s = pcall(UI.GetScale)
        if okS and type(s) == "number" and s > 0 then scale = s end
    end
    local physW = graphics and tonumber(graphics.width) or 0
    local physH = graphics and tonumber(graphics.height) or 0
    state.widgetById = {}
    state.revision = state.revision + 1
    local rootSnap = nil
    if root then
        local okSnap, snapOrErr = pcall(snapshotWidget, root, 0)
        if okSnap then
            rootSnap = snapOrErr
        else
            print("[MakerLiveDev] snapshotWidget error: " .. tostring(snapOrErr))
        end
    end
    local payload = {
        revision = state.revision,
        externalMode = state.externalMode,
        frozen = state.frozen,
        inspectorAvailable = state.inspectorInited,
        viewport = {
            width = physW > 0 and (physW / scale) or 0,
            height = physH > 0 and (physH / scale) or 0,
            scale = scale,
            physicalWidth = physW,
            physicalHeight = physH,
        },
        root = rootSnap,
        hotReloadEvents = state.hotReloadEvents,
    }
    local ok, encoded = pcall(cjson.encode, payload)
    if ok and type(encoded) == "string" then
        writeText(TREE_PATH, encoded)
    elseif not ok then
        print("[MakerLiveDev] cjson.encode error: " .. tostring(encoded))
    end
end

-- ============================================================================
-- Lua & .ui.json Hot Reload Engine (in-place module patching + upvalue transfer)
-- ============================================================================

local function transferUpvalues(newFn, oldFn)
    if type(debug) ~= "table" or type(debug.getupvalue) ~= "function" or type(debug.setupvalue) ~= "function" then
        return
    end
    local oldMap = {}
    local i = 1
    while true do
        local name, val = debug.getupvalue(oldFn, i)
        if not name then break end
        if name ~= "_ENV" then oldMap[name] = { idx = i, val = val } end
        i = i + 1
    end
    local j = 1
    while true do
        local name, val = debug.getupvalue(newFn, j)
        if not name then break end
        local matched = oldMap[name]
        if matched and matched.val ~= nil and type(matched.val) ~= "function" and type(val) ~= "function" then
            -- Preserve runtime-initialized state (nil -> value, userdata, or empty state tables),
            -- while allowing newly edited scalar constants and non-empty config tables to take effect.
            local shouldPreserve = (val == nil)
                or (type(matched.val) == "userdata")
                or (type(matched.val) == "table" and type(val) == "table" and next(val) == nil)
            if shouldPreserve then
                pcall(debug.setupvalue, newFn, j, matched.val)
            end
        end
        j = j + 1
    end
end

local function candidateModuleKeys(relPath)
    local norm = tostring(relPath or ""):gsub("\\", "/")
    local noExt = norm:gsub("%.lua$", "")
    local stripped = noExt:gsub("^scripts/", "")
    local dotted = stripped:gsub("/", ".")
    local out = {}
    local seen = {}
    for _, k in ipairs({ dotted, stripped, noExt, norm:gsub("^scripts/", ""), norm }) do
        if k ~= "" and not seen[k] then
            seen[k] = true
            out[#out + 1] = k
        end
    end
    return out
end

local function hotReloadLua(relPath, content)
    if type(content) ~= "string" then
        pushHotReloadEvent({ ok = false, kind = "lua", relPath = relPath, error = "empty_content" })
        return
    end
    local chunk, compileErr = load(content, "@" .. tostring(relPath), "t")
    if not chunk then
        local msg = tostring(compileErr)
        print("[MakerLiveDev] Hot reload syntax error in " .. tostring(relPath) .. ": " .. msg)
        pushHotReloadEvent({ ok = false, kind = "lua", relPath = relPath, mode = "syntax_error", error = msg })
        return
    end
    local matchedKey, oldMod = nil, nil
    for _, key in ipairs(candidateModuleKeys(relPath)) do
        local loaded = state.loadedModules[key]
        if loaded == nil then loaded = package.loaded[key] end
        if loaded ~= nil then
            matchedKey = key
            oldMod = loaded
            break
        end
    end
    if not matchedKey then
        local normTarget = tostring(relPath or ""):gsub("\\", "/"):gsub("^scripts/", ""):gsub("%.lua$", ""):lower()
        local function scanRegistry(reg)
            for k, loaded in pairs(reg) do
                if type(k) == "string" and loaded ~= nil then
                    local normK = k:gsub("\\", "/"):gsub("%.", "/"):gsub("^scripts/", ""):gsub("%.lua$", ""):lower()
                    if normK == normTarget then
                        matchedKey = k
                        oldMod = loaded
                        return true
                    end
                end
            end
            return false
        end
        if not scanRegistry(state.loadedModules) then
            scanRegistry(package.loaded)
        end
    end
    if not matchedKey then
        -- Entry scripts or not-yet-required modules cannot be hot-patched safely in-place.
        pushHotReloadEvent({
            ok = true,
            kind = "lua",
            relPath = relPath,
            mode = "requires_restart",
            message = "入口或尚未加载的脚本已保存；点击「刷新重开」即可快速加载。"
        })
        return
    end
    local okRun, newMod = pcall(chunk)
    if not okRun then
        local msg = tostring(newMod)
        print("[MakerLiveDev] Hot reload runtime error in " .. tostring(relPath) .. ": " .. msg)
        pushHotReloadEvent({ ok = false, kind = "lua", relPath = relPath, mode = "runtime_error", error = msg })
        return
    end
    local patchedCount = 0
    local rebuilt = false
    if type(oldMod) == "table" and type(newMod) == "table" then
        for k, v in pairs(newMod) do
            if k == "__index" and v == newMod then
                oldMod.__index = oldMod
            else
                local prev = oldMod[k]
                if type(v) == "function" and type(prev) == "function" then
                    transferUpvalues(v, prev)
                end
                oldMod[k] = v
                patchedCount = patchedCount + 1
            end
        end
        for _, hookName in ipairs({ "OnHotReload", "Rebuild", "RefreshUI", "Refresh" }) do
            local hook = rawget(oldMod, hookName)
            if type(hook) == "function" then
                local okHook = pcall(hook, oldMod)
                if okHook then rebuilt = true; break end
            end
        end
    else
        state.loadedModules[matchedKey] = newMod
        package.loaded[matchedKey] = newMod
        patchedCount = 1
    end
    print(string.format("[MakerLiveDev] Hot-reloaded %s (%s, %d symbols%s)", tostring(relPath), matchedKey, patchedCount, rebuilt and ", rebuilt UI" or ""))
    pushHotReloadEvent({
        ok = true,
        kind = "lua",
        relPath = relPath,
        moduleKey = matchedKey,
        mode = rebuilt and "rebuilt" or "in_place",
        patchedCount = patchedCount,
        message = rebuilt
            and ("已热加载 " .. tostring(relPath) .. " 并重绘界面")
            or ("已热加载 " .. tostring(relPath) .. "（更新 " .. tostring(patchedCount) .. " 项，未重启）"),
    })
end

local UI_JSON_STYLE_KEYS = {
    left = true, top = true, right = true, bottom = true,
    width = true, height = true, opacity = true, visible = true,
    fontSize = true, text = true, title = true,
    backgroundColor = true, color = true, fontColor = true, textColor = true,
    borderRadius = true, padding = true, margin = true, gap = true, position = true,
}

local function indexWidgetsByExplicitId(widget, map)
    if type(widget) ~= "table" then return end
    local eid = widget.props and widget.props.id
    if type(eid) == "string" and eid ~= "" then map[eid] = widget end
    for _, child in ipairs(structuralChildren(widget)) do
        indexWidgetsByExplicitId(child, map)
    end
end

local function applyUiJsonNode(node, widgetByExplicitId, stats)
    if type(node) ~= "table" then return end
    local id = node.id or (type(node.props) == "table" and node.props.id)
    if type(id) == "string" and widgetByExplicitId[id] then
        local style = {}
        local count = 0
        local src = type(node.props) == "table" and node.props or node
        for k, v in pairs(src) do
            if UI_JSON_STYLE_KEYS[k] then style[k] = v; count = count + 1 end
        end
        if type(node.x) == "number" and style.left == nil then style.left = node.x; count = count + 1 end
        if type(node.y) == "number" and style.top == nil then style.top = node.y; count = count + 1 end
        if type(node.w) == "number" and style.width == nil then style.width = node.w; count = count + 1 end
        if type(node.h) == "number" and style.height == nil then style.height = node.h; count = count + 1 end
        if count > 0 then
            local ok = applyWidgetPatch(widgetByExplicitId[id], style, false)
            if ok then stats.updated = stats.updated + 1 end
        end
    end
    for _, child in ipairs(node.children or {}) do
        applyUiJsonNode(child, widgetByExplicitId, stats)
    end
end

local function hotReloadUiJson(relPath, content)
    if not cjson then return end
    local ok, parsed = pcall(cjson.decode, content)
    if not ok or type(parsed) ~= "table" then
        pushHotReloadEvent({ ok = false, kind = "ui_json", relPath = relPath, error = "invalid_json" })
        return
    end
    local UI = getUIModule()
    local root = UI and UI.GetRoot and UI.GetRoot() or nil
    if not root then return end
    local byId = {}
    indexWidgetsByExplicitId(root, byId)
    local stats = { updated = 0 }
    applyUiJsonNode(parsed.root or parsed, byId, stats)
    pushHotReloadEvent({
        ok = true,
        kind = "ui_json",
        relPath = relPath,
        mode = stats.updated > 0 and "in_place" or "no_matching_widgets",
        updatedWidgets = stats.updated,
        message = stats.updated > 0
            and ("已热同步 " .. tostring(relPath) .. "（更新 " .. tostring(stats.updated) .. " 个控件）")
            or ("已保存 " .. tostring(relPath) .. "（当前画面无匹配控件 ID）"),
    })
end

local function processCommands()
    if not cjson then return false end
    local raw = readText(CMD_PATH)
    if not raw or raw == "" then return false end
    local ok, payload = pcall(cjson.decode, raw)
    if not ok or type(payload) ~= "table" then return false end
    local cmds = payload.commands
    if type(cmds) ~= "table" then return false end
    local changed = false
    for _, cmd in ipairs(cmds) do
        local id = tonumber(cmd.id) or 0
        if id > state.lastCmdId then
            state.lastCmdId = id
            if cmd.type == "ui.external_mode" then
                setExternalMode(cmd.enabled == true)
                changed = true
            elseif cmd.type == "ui.freeze" then
                setFrozen(cmd.frozen == true)
                changed = true
            elseif cmd.type == "ui.patch" and type(cmd.nodeId) == "string" then
                local w = state.widgetById[cmd.nodeId]
                if w then
                    applyWidgetPatch(w, cmd.props or {}, false)
                    changed = true
                end
            elseif cmd.type == "ui.revert" and type(cmd.nodeId) == "string" then
                local w = state.widgetById[cmd.nodeId]
                if w then
                    applyWidgetPatch(w, cmd.props or {}, true)
                    changed = true
                end
            elseif cmd.type == "lua.hotreload" then
                hotReloadLua(cmd.relPath, cmd.content)
                changed = true
            elseif cmd.type == "ui_json.hotreload" then
                hotReloadUiJson(cmd.relPath, cmd.content)
                changed = true
            end
        end
    end
    return changed
end

function Bridge.PreInit()
    UI_INSPECTOR_ENABLED = true
    if not state.requireHooked then
        local origRequire = rawget(_G, "require")
        if type(origRequire) == "function" then
            state.requireHooked = true
            rawset(_G, "require", function(modName, ...)
                local res = origRequire(modName, ...)
                if type(modName) == "string" and res ~= nil then
                    state.loadedModules[modName] = res
                end
                return res
            end)
        end
    end
end

function Bridge.Start()
    if state.started then return end
    state.started = true
    UI_INSPECTOR_ENABLED = true
    local isWeb = detectWeb()
    print("[MakerLiveDev] Bridge active (web=" .. tostring(isWeb) .. ", cjson=" .. tostring(cjson ~= nil) .. ")")
    ensureBuiltInInspector()
    if isWeb then
        writeText(CMD_PATH, '{"commands":[]}')
        writeTreeSnapshot()
    end
    local subscribed = false
    if type(Node) == "function" then
        local okNode = pcall(function()
            state.eventNode = Node()
            state.eventSO = state.eventNode:CreateScriptObject("LuaScriptObject")
            state.eventSO:SubscribeToEvent("Update", function(_, _, eventData)
                local dt = 1 / 60
                if eventData ~= nil then
                    local okDt, v = pcall(function() return eventData["TimeStep"]:GetFloat() end)
                    if okDt and type(v) == "number" then dt = v end
                end
                Bridge.Update(dt)
            end)
            subscribed = true
        end)
        if not okNode then subscribed = false end
    end
    if not subscribed and type(SubscribeToEvent) == "function" then
        rawset(_G, "__MakerLiveDev_OnEndFrame", function()
            Bridge.Update(1 / 60)
        end)
        pcall(SubscribeToEvent, "EndFrame", "__MakerLiveDev_OnEndFrame")
    end
end

function Bridge.Update(dt)
    if not state.inspectorInited then ensureBuiltInInspector() end
    if not detectWeb() then return end
    local delta = tonumber(dt) or 0.016
    state.elapsed = state.elapsed + delta
    state.treeElapsed = state.treeElapsed + delta
    if state.elapsed < state.pollInterval then return end
    state.elapsed = 0
    local changed = processCommands()
    if changed or state.treeElapsed >= state.treeInterval then
        state.treeElapsed = 0
        writeTreeSnapshot()
    end
end

return Bridge
`;

export function renderLiveDevEntryShim(originalEntry: string): string {
  const safeEntry = originalEntry.replace(/\\/g, '/');
  const modName = safeEntry.replace(/\.lua$/i, '');
  return `-- Maker MCP Local Preview Live Dev Entry Shim (temporary; never modifies original project)
UI_INSPECTOR_ENABLED = true
local __makerBridge = nil
do
    local ok, mod = pcall(require, "${LIVE_DEV_BRIDGE_MODULE}")
    if ok and type(mod) == "table" then
        __makerBridge = mod
        if type(__makerBridge.PreInit) == "function" then pcall(__makerBridge.PreInit) end
    end
end

-- Execute original entry preserving original script semantics and line numbers (never runs twice).
do
    local file = cache and (cache:GetFile("scripts/${safeEntry}") or cache:GetFile("Scripts/${safeEntry}") or cache:GetFile("${safeEntry}"))
    if file then
        local src = file:ReadString()
        local chunk, err = load(src, "@scripts/${safeEntry}", "t")
        if not chunk then error(err) end
        chunk()
    else
        require("${modName}")
    end
end

if __makerBridge then
    local __origStart = rawget(_G, "Start")
    if type(__origStart) == "function" then
        rawset(_G, "Start", function(...)
            local res = __origStart(...)
            pcall(__makerBridge.Start)
            return res
        end)
    else
        pcall(__makerBridge.Start)
    end
end
`;
}

export const MAKER_LIVE_DEV_BRIDGE_DIGEST = createHash('sha256')
  .update(MAKER_LIVE_DEV_BRIDGE_LUA)
  .digest('hex');
