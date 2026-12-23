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
    fileEvent = nil,
    isWeb = nil,
    requireHooked = false,
    loadedModules = {},
    tempHiddenWidgets = {},
    nvgHooked = false,
    nvgSampleRequested = false,
    nvgSampleCommand = nil,
    nvgSampleCompleted = nil,
    nvgInGameFrame = false,
    nvgViewport = nil,
    nvgStack = {},
    nvgFrameItems = {},
    nvgFrameSeen = {},
    nvgFrameCounts = {},
    nvgCaptured = {},
    nvgOverrides = {},
    nvgHidden = {},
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
    if state.fileEvent then
        ev.revision = state.fileEvent.revision
        ev.seq = state.fileEvent.fileSeq
    end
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

local installPinHooks

local function applyWidgetVisibility(widget, visible)
    if type(widget) ~= "table" then return end
    state.applyingPin = true
    if type(widget.SetVisible) == "function" then
        pcall(function() widget:SetVisible(visible) end)
    elseif type(widget.props) == "table" then
        widget.props.visible = visible
        if type(widget.MarkDirty) == "function" then
            pcall(function() widget:MarkDirty() end)
        end
    end
    state.applyingPin = false
end

local function restoreAllTempHidden()
    for w, origVis in pairs(state.tempHiddenWidgets) do
        if type(w) == "table" then
            rawset(w, "__makerTempHidden", nil)
            applyWidgetVisibility(w, origVis ~= false)
        end
    end
    state.tempHiddenWidgets = {}
    state.nvgHidden = {}
end

local function setWidgetTempHidden(widget, hidden)
    if type(widget) ~= "table" then return end
    if installPinHooks then installPinHooks(widget) end
    if hidden then
        if state.tempHiddenWidgets[widget] == nil then
            state.tempHiddenWidgets[widget] = not (widget.props and widget.props.visible == false)
        end
        if not rawget(widget, "__makerOrigSetVisible") and type(widget.SetVisible) == "function" then
            local origFn = widget.SetVisible
            rawset(widget, "__makerOrigSetVisible", origFn)
            rawset(widget, "SetVisible", function(self, visible, ...)
                if not state.applyingPin and rawget(self, "__makerTempHidden") then
                    state.tempHiddenWidgets[self] = (visible ~= false)
                    return self
                end
                return origFn(self, visible, ...)
            end)
        end
        rawset(widget, "__makerTempHidden", true)
        applyWidgetVisibility(widget, false)
    else
        local origVis = state.tempHiddenWidgets[widget]
        if origVis == nil then return end
        state.tempHiddenWidgets[widget] = nil
        rawset(widget, "__makerTempHidden", nil)
        applyWidgetVisibility(widget, origVis ~= false)
    end
end

local function setExternalMode(enabled)
    state.externalMode = enabled == true
    local Inspector = getInspectorModule()
    local ctx = getInspectorContext()
    if state.externalMode then
        state.nvgSampleRequested = true
        if Inspector and type(Inspector.IsActive) == "function" and Inspector.IsActive() then
            pcall(function() Inspector.Exit() end)
        end
        if ctx and ctx.HOTKEY ~= nil then
            state.savedHotkey = ctx.HOTKEY
            ctx.HOTKEY = nil
        end
    else
        state.nvgSampleRequested = false
        restoreAllTempHidden()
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

local function wrapClassPinHooks(cls, seen)
    if type(cls) ~= "table" or seen[cls] then return end
    seen[cls] = true
    if cls.__index == cls then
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
        local rawVis = rawget(cls, "SetVisible")
        if type(rawVis) == "function" and not rawget(cls, "__makerPinHook_SetVisible") then
            cls["__makerPinHook_SetVisible"] = true
            cls.SetVisible = function(self, visible, ...)
                if not state.applyingPin and type(self) == "table" and rawget(self, "__makerTempHidden") then
                    state.tempHiddenWidgets[self] = (visible ~= false)
                    return self
                end
                return rawVis(self, visible, ...)
            end
        end
        local sm = rawget(cls, "_setterMap")
        if type(sm) == "table" and type(cls.SetVisible) == "function" then
            sm.visible = cls.SetVisible
        end
    end
    local sup = rawget(cls, "_super")
    if type(sup) == "table" then wrapClassPinHooks(sup, seen) end
    local mt = getmetatable(cls)
    if type(mt) == "table" then
        if type(mt.__index) == "table" then wrapClassPinHooks(mt.__index, seen) end
        wrapClassPinHooks(mt, seen)
    end
end

installPinHooks = function(sampleWidget)
    local seen = {}
    if type(sampleWidget) == "table" then
        wrapClassPinHooks(sampleWidget, seen)
    end
    if state.pinHooksInstalled then return end
    local UI = getUIModule()
    if UI then
        for _, v in pairs(UI) do wrapClassPinHooks(v, seen) end
    end
    for _, loaded in pairs(package.loaded) do
        if type(loaded) == "table" then wrapClassPinHooks(loaded, seen) end
    end
    for _, loaded in pairs(state.loadedModules) do
        if type(loaded) == "table" then wrapClassPinHooks(loaded, seen) end
    end
    state.pinHooksInstalled = true
end

local function clearRemovedYogaProp(widget, key)
    if not widget.node then return end
    if key == "width" then
        if type(widget.SetWidthAuto) == "function" then
            pcall(function() widget:SetWidthAuto() end)
        elseif type(YGNodeStyleSetWidthAuto) == "function" then
            pcall(YGNodeStyleSetWidthAuto, widget.node)
        end
    elseif key == "height" then
        if type(widget.SetHeightAuto) == "function" then
            pcall(function() widget:SetHeightAuto() end)
        elseif type(YGNodeStyleSetHeightAuto) == "function" then
            pcall(YGNodeStyleSetHeightAuto, widget.node)
        end
    elseif key == "left" and type(YGNodeStyleSetPosition) == "function" and YGEdgeLeft ~= nil and YGUndefined ~= nil then
        pcall(YGNodeStyleSetPosition, widget.node, YGEdgeLeft, YGUndefined)
    elseif key == "top" and type(YGNodeStyleSetPosition) == "function" and YGEdgeTop ~= nil and YGUndefined ~= nil then
        pcall(YGNodeStyleSetPosition, widget.node, YGEdgeTop, YGUndefined)
    elseif key == "right" and type(YGNodeStyleSetPosition) == "function" and YGEdgeRight ~= nil and YGUndefined ~= nil then
        pcall(YGNodeStyleSetPosition, widget.node, YGEdgeRight, YGUndefined)
    elseif key == "bottom" and type(YGNodeStyleSetPosition) == "function" and YGEdgeBottom ~= nil and YGUndefined ~= nil then
        pcall(YGNodeStyleSetPosition, widget.node, YGEdgeBottom, YGUndefined)
    elseif key == "position" and type(YGNodeStyleSetPositionType) == "function" and YGPositionTypeRelative ~= nil then
        pcall(YGNodeStyleSetPositionType, widget.node, YGPositionTypeRelative)
    end
end

local REMOVED_STYLE_DEFAULTS = {
    position = "relative",
    opacity = 1,
    visible = true,
}

local function applyWidgetPatch(widget, props, clearPin, removeKeys)
    if type(widget) ~= "table" or type(props) ~= "table" then return false, "invalid_target" end
    installPinHooks(widget)
    if clearPin then
        widget.__makerPins = nil
    else
        widget.__makerPins = widget.__makerPins or {}
    end
    local style = {}
    local hasStyle = false
    for k, v in pairs(props) do
        if type(k) == "string" and k:sub(1, 1) ~= "$" and k ~= "children" then
            style[k] = v
            hasStyle = true
            if not clearPin then widget.__makerPins[k] = v end
        end
    end
    local keysToClear = {}
    if clearPin and type(removeKeys) == "table" then
        for _, rk in ipairs(removeKeys) do
            if type(rk) == "string" and rk:sub(1, 1) ~= "$" and rk ~= "children" and style[rk] == nil then
                keysToClear[#keysToClear + 1] = rk
                if REMOVED_STYLE_DEFAULTS[rk] ~= nil then
                    style[rk] = REMOVED_STYLE_DEFAULTS[rk]
                    hasStyle = true
                end
            end
        end
    end
    state.applyingPin = true
    local ok, err = true, nil
    if hasStyle then
        ok, err = pcall(function() widget:SetStyle(style) end)
    end
    if ok then
        local txt = style.text or style.title
        if type(txt) == "string" and type(widget.SetText) == "function" then
            pcall(function() widget:SetText(txt) end)
        end
        if #keysToClear > 0 then
            for _, rk in ipairs(keysToClear) do
                if type(widget.props) == "table" then
                    widget.props[rk] = nil
                end
                clearRemovedYogaProp(widget, rk)
            end
            if type(widget.MarkLayoutDirty) == "function" then
                pcall(function() widget:MarkLayoutDirty() end)
            end
            if type(widget.parent) == "table" and type(widget.parent.MarkLayoutDirty) == "function" then
                pcall(function() widget.parent:MarkLayoutDirty() end)
            end
        end
    end
    state.applyingPin = false
    return ok, ok and nil or tostring(err)
end

local VISUAL_WIDGET_CLASSES = {
    Button = true, Image = true, Sprite = true, Label = true, TextField = true,
    Slider = true, Checkbox = true, Toggle = true, ProgressBar = true,
    Avatar = true, Badge = true, Card = true, Icon = true, Spine = true,
    RichText = true, Dropdown = true,
}

local function hasVisibleColor(colorVal)
    if not colorVal or colorVal == false then return false end
    if type(colorVal) == "string" then
        local lower = colorVal:lower()
        return lower ~= "" and lower ~= "transparent" and lower ~= "none"
    end
    if type(colorVal) == "table" then
        local a = colorVal[4] or colorVal.a
        if type(a) == "number" and a <= 0 then return false end
        return true
    end
    return true
end

local function stampUiJsonSubtree(widget, resourceId)
    if type(widget) ~= "table" then return end
    rawset(widget, "__makerUiJson", resourceId)
    for _, ch in ipairs(structuralChildren(widget)) do
        stampUiJsonSubtree(ch, resourceId)
    end
end

local function hookUiJsonLoader(mod)
    if type(mod) ~= "table" then return end
    local loader = rawget(mod, "UILoader")
    if type(loader) == "table" and loader ~= mod then hookUiJsonLoader(loader) end
    if not (rawget(mod, "GetRoot") or rawget(mod, "LoadFromFile") or rawget(mod, "Decode")) then
        return
    end
    for _, fnName in ipairs({ "LoadJSON", "LoadFromFile", "Load" }) do
        local rawFn = rawget(mod, fnName)
        if type(rawFn) == "function" and not rawget(mod, "__makerJsonHook_" .. fnName) then
            rawset(mod, "__makerJsonHook_" .. fnName, true)
            rawset(mod, fnName, function(a, b, ...)
                local inst, err = rawFn(a, b, ...)
                local resourceId = type(a) == "string" and a or (type(b) == "string" and b or nil)
                if type(inst) == "table" and type(resourceId) == "string" and resourceId:find("%.ui%.json") then
                    local rootW = inst
                    if type(inst.GetRoot) == "function" then
                        local okR, r = pcall(function() return inst:GetRoot() end)
                        if okR and type(r) == "table" then rootW = r end
                    elseif type(inst.root) == "table" then
                        rootW = inst.root
                    end
                    stampUiJsonSubtree(rootW, resourceId)
                end
                return inst, err
            end)
        end
    end
end

local function snapshotWidget(widget, depth, inheritedUiJson)
    if depth > 28 then return nil end
    local id = widgetId(widget)
    state.widgetById[id] = widget
    local props = {}
    local srcProps = widget.props or {}
    for _, key in ipairs({
        "id", "text", "title", "visible", "position", "pointerEvents",
        "left", "top", "right", "bottom", "width", "height",
        "minWidth", "minHeight", "maxWidth", "maxHeight",
        "opacity", "fontSize", "flexDirection", "justifyContent", "alignItems",
        "gap", "padding", "margin", "borderRadius", "borderWidth",
        "backgroundColor", "backgroundImage", "image", "sprite",
        "color", "fontColor", "textColor"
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
    local ownUiJson = rawget(widget, "__makerUiJson")
    if type(ownUiJson) ~= "string" or ownUiJson == "" then
        ownUiJson = nil
    end
    local srcFile = normalizeSourceFile(widget._sourceFile or "")
    local effectiveUiJson = ownUiJson
    local isUiJsonRoot = ownUiJson ~= nil and ownUiJson ~= inheritedUiJson
    local children = {}
    for _, child in ipairs(structuralChildren(widget)) do
        local snap = snapshotWidget(child, depth + 1, effectiveUiJson)
        if snap then
            children[#children + 1] = snap
        end
    end
    local clsName = tostring(widget._className or "Widget")
    local pe = type(srcProps.pointerEvents) == "string" and srcProps.pointerEvents or ""
    local hasVisual = VISUAL_WIDGET_CLASSES[clsName] == true
        or (type(srcProps.text) == "string" and srcProps.text ~= "")
        or (type(srcProps.title) == "string" and srcProps.title ~= "")
        or (type(srcProps.backgroundImage) == "string" and srcProps.backgroundImage ~= "")
        or (type(srcProps.image) == "string" and srcProps.image ~= "")
        or (type(srcProps.sprite) == "string" and srcProps.sprite ~= "")
        or hasVisibleColor(srcProps.backgroundColor)
        or (type(srcProps.borderWidth) == "number" and srcProps.borderWidth > 0)
    local isTransparentShell = (not hasVisual) and (pe == "none" or pe == "box-none" or #children > 0)
    local origin = effectiveUiJson and "ui_json" or "lua"
    local label = (type(srcProps.id) == "string" and srcProps.id ~= "" and srcProps.id)
        or (type(srcProps.text) == "string" and srcProps.text ~= "" and srcProps.text:sub(1, 24))
        or (type(srcProps.title) == "string" and srcProps.title ~= "" and srcProps.title:sub(1, 24))
        or clsName
    return {
        id = id,
        kind = "ui",
        origin = origin,
        uiJsonFile = effectiveUiJson,
        isUiJsonRoot = isUiJsonRoot or nil,
        type = clsName,
        name = label,
        path = pathStr,
        visible = srcProps.visible ~= false,
        tempHidden = rawget(widget, "__makerTempHidden") == true,
        temporaryOverride = next(rawget(widget, "__makerPins") or {}) ~= nil,
        pointerEvents = pe,
        hasVisual = hasVisual,
        isTransparentShell = isTransparentShell,
        props = props,
        source = {
            file = effectiveUiJson or srcFile,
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
    if state.externalMode and (state.revision % 2 == 0) then
        state.nvgSampleRequested = true
    end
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
        lastCmdId = state.lastCmdId,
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
        nvgViewport = state.nvgViewport,
        nvgNodes = state.nvgCaptured,
        nvgSampleCommand = state.nvgSampleCompleted,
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

local function rebindModuleUpvalues(fn, newMod, oldMod, visited)
    if type(fn) ~= "function" or visited[fn] then return end
    if type(debug) ~= "table" or type(debug.getupvalue) ~= "function" or type(debug.setupvalue) ~= "function" then
        return
    end
    visited[fn] = true
    local i = 1
    while true do
        local name, val = debug.getupvalue(fn, i)
        if not name then break end
        if val == newMod then
            pcall(debug.setupvalue, fn, i, oldMod)
        elseif type(val) == "function" then
            rebindModuleUpvalues(val, newMod, oldMod, visited)
        elseif type(val) == "table" and val ~= _G and val ~= oldMod and not visited[val] then
            if rawget(val, "__index") == newMod then
                rawset(val, "__index", oldMod)
            end
        end
        i = i + 1
    end
end

local function transferUpvalues(newFn, oldFn, newMod)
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
        if val ~= newMod then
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
            message = "入口或尚未加载的脚本已保存，请点击「重新构建」使更改生效。"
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
    local hookError
    if type(oldMod) == "table" and type(newMod) == "table" then
        local visitedUpvalues = {}
        local function rebindValue(val)
            if type(val) == "function" then
                rebindModuleUpvalues(val, newMod, oldMod, visitedUpvalues)
            elseif type(val) == "table" and val ~= oldMod and val ~= newMod and val ~= _G and not visitedUpvalues[val] then
                visitedUpvalues[val] = true
                if rawget(val, "__index") == newMod then
                    rawset(val, "__index", oldMod)
                end
                for _, subV in pairs(val) do
                    if type(subV) == "function" then
                        rebindModuleUpvalues(subV, newMod, oldMod, visitedUpvalues)
                    end
                end
            end
        end
        if rawget(newMod, "__index") == newMod then
            rawset(newMod, "__index", oldMod)
        end
        for k, v in pairs(newMod) do
            if k == "__index" and (v == newMod or v == oldMod) then
                oldMod.__index = oldMod
            else
                local prev = oldMod[k]
                if type(v) == "function" and type(prev) == "function" then
                    transferUpvalues(v, prev, newMod)
                end
                rebindValue(v)
                oldMod[k] = v
                patchedCount = patchedCount + 1
            end
        end
        for _, hookName in ipairs({ "OnHotReload", "Rebuild", "RefreshUI", "Refresh" }) do
            local hook = rawget(oldMod, hookName)
            if type(hook) == "function" then
                local okHook, err = pcall(hook, oldMod)
                if okHook then
                    rebuilt = true
                    break
                end
                hookError = hookName .. ": " .. tostring(err)
            end
        end
    else
        state.loadedModules[matchedKey] = newMod
        package.loaded[matchedKey] = newMod
        patchedCount = 1
    end
    print(string.format("[MakerLiveDev] Hot-reloaded %s (%s, %d symbols%s)", tostring(relPath), matchedKey, patchedCount, rebuilt and ", rebuilt UI" or ""))
    pushHotReloadEvent({
        ok = rebuilt or hookError == nil,
        kind = "lua",
        relPath = relPath,
        moduleKey = matchedKey,
        mode = rebuilt and "rebuilt" or hookError and "refresh_hook_error" or "in_place",
        error = not rebuilt and hookError or nil,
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

local function normalizeUiJsonKey(pathStr)
    if type(pathStr) ~= "string" or pathStr == "" then return nil end
    local norm = pathStr:gsub("\\", "/"):gsub("^%./+", ""):gsub("^/+", "")
    norm = norm:gsub("^assets/", "")
    if norm == "" then return nil end
    return norm:lower()
end

local function indexWidgetsByExplicitId(widget, map, targetUiJsonKey)
    if type(widget) ~= "table" then return end
    local ownKey = normalizeUiJsonKey(rawget(widget, "__makerUiJson"))
    local eid = widget.props and widget.props.id
    if type(eid) == "string" and eid ~= "" and targetUiJsonKey ~= nil and ownKey == targetUiJsonKey then
        local bucket = map[eid]
        if not bucket then
            bucket = {}
            map[eid] = bucket
        end
        bucket[#bucket + 1] = widget
    end
    for _, child in ipairs(structuralChildren(widget)) do
        indexWidgetsByExplicitId(child, map, targetUiJsonKey)
    end
end

local function sameJsonValue(a, b)
    if a == b then return true end
    if type(a) ~= "table" or type(b) ~= "table" then return false end
    for k, v in pairs(a) do if not sameJsonValue(v, b[k]) then return false end end
    for k in pairs(b) do if a[k] == nil then return false end end
    return true
end

local function canApplyUiJsonValue(value)
    return value ~= nil and type(value) ~= "userdata"
        and (type(value) ~= "string" or value:sub(1, 1) ~= "$")
end

-- Validate the shape before touching mounted widgets. Only changed authored styles
-- are applied, so e.g. a width edit cannot restore unrelated runtime text or visibility.
local function planUiJsonPatch(before, after, plan, ids, appliedById)
    if type(before) ~= "table" or type(after) ~= "table" then return false end
    local props = type(after.props) == "table" and after.props or after
    local id = after.id or props.id
    if type(id) == "string" and id ~= "" then ids[id] = (ids[id] or 0) + 1 end
    local changes, authored = {}, {}
    local function collect(old, new, nodeFields)
        for k in pairs(old) do if new[k] == nil then return false end end
        for k, v in pairs(new) do
            local nested = nodeFields and (k == "children" or k == "props")
            if UI_JSON_STYLE_KEYS[k] then authored[k] = v end
            if not nested and not sameJsonValue(old[k], v) then
                if not UI_JSON_STYLE_KEYS[k] or not canApplyUiJsonValue(v) then return false end
                changes[k] = v
            end
        end
        return true
    end
    if not collect(before, after, true) then return false end
    if before.props ~= nil or after.props ~= nil then
        if type(before.props) ~= "table" or type(after.props) ~= "table"
            or not collect(before.props, after.props, false) then return false end
    end
    local applied = appliedById[id]
    if next(changes) or applied then
        if type(id) ~= "string" or id == "" then return false end
        -- A partial write cannot make removals or template values safe to apply.
        for _, propsApplied in pairs(applied or {}) do
            for key in pairs(propsApplied) do
                if changes[key] == nil and not canApplyUiJsonValue(authored[key]) then return false end
            end
        end
        plan[id] = { changes = changes, authored = authored }
    end
    local oldKids, newKids = before.children or {}, after.children or {}
    if type(oldKids) ~= "table" or type(newKids) ~= "table" or #oldKids ~= #newKids then return false end
    for i, child in ipairs(newKids) do
        if not planUiJsonPatch(oldKids[i], child, plan, ids, appliedById) then return false end
    end
    return true
end

local function styleForUiJsonInstance(patch, applied)
    local style = {}
    for key, value in pairs(patch.changes) do
        if not sameJsonValue(applied[key], value) then style[key] = value end
    end
    for key, value in pairs(applied) do
        -- A later save may put an already-applied field back to the document baseline.
        if patch.changes[key] == nil and not sameJsonValue(patch.authored[key], value) then
            style[key] = patch.authored[key]
        end
    end
    return style
end

local function copyJsonValue(value)
    if type(value) ~= "table" then return value end
    local copy = {}
    for key, item in pairs(value) do copy[key] = copyJsonValue(item) end
    return copy
end

local lastUiJsonContent = {}
-- Only successful writes are tracked here. Runtime changes to props never advance this baseline.
local partialUiJsonStyles = {}
local function hotReloadUiJson(relPath, content, previousContent)
    if not cjson then return end
    local ok, parsed = pcall(cjson.decode, content)
    if not ok or type(parsed) ~= "table" then
        pushHotReloadEvent({ ok = false, kind = "ui_json", relPath = relPath, error = "invalid_json" })
        return
    end
    local targetKey = normalizeUiJsonKey(relPath)
    local baseline = lastUiJsonContent[targetKey] or previousContent
    if targetKey and type(baseline) == "string" then lastUiJsonContent[targetKey] = baseline end
    local okBefore, before
    if type(baseline) == "string" then okBefore, before = pcall(cjson.decode, baseline) end
    local appliedById = partialUiJsonStyles[targetKey] or {}
    local plan, ids = {}, {}
    local okPlan = okBefore and type(before) == "table"
        and sameJsonValue(before.root and before.params, parsed.root and parsed.params)
        and planUiJsonPatch(before.root or before, parsed.root or parsed, plan, ids, appliedById)
    if okPlan then
        for id in pairs(plan) do if ids[id] ~= 1 then okPlan = false; break end end
    end
    if not okPlan then
        pushHotReloadEvent({
            ok = false, kind = "ui_json", relPath = relPath, mode = "requires_restart",
            error = baseline and "unsupported_document_change" or "missing_document_baseline",
        })
        return
    end
    local UI = getUIModule()
    local root = UI and UI.GetRoot and UI.GetRoot() or nil
    local byId = {}
    indexWidgetsByExplicitId(root, byId, targetKey)
    local updated, missing, failed = {}, {}, {}
    for id, patch in pairs(plan) do
        local targets = byId[id]
        if not targets then missing[#missing + 1] = id end
        local appliedByWidget = appliedById[id] or setmetatable({}, { __mode = "k" })
        for _, widget in ipairs(targets or {}) do
            local applied = appliedByWidget[widget] or {}
            local style = styleForUiJsonInstance(patch, applied)
            if next(style) then
                local pins = rawget(widget, "__makerPins") or {}
                local blocked = false
                for key in pairs(style) do if pins[key] ~= nil then blocked = true; break end end
                if blocked then
                    failed[#failed + 1] = { id = id, error = "temporary_override" }
                else
                    local okStyle, err = pcall(function() widget:SetStyle(copyJsonValue(style)) end)
                    if okStyle then
                        for key, value in pairs(style) do applied[key] = value end
                        appliedByWidget[widget] = applied
                        appliedById[id] = appliedByWidget
                        updated[#updated + 1] = widgetId(widget)
                    else
                        failed[#failed + 1] = { id = id, error = tostring(err) }
                    end
                end
            end
        end
    end
    if targetKey then
        if #missing == 0 and #failed == 0 then
            lastUiJsonContent[targetKey] = content
            partialUiJsonStyles[targetKey] = nil
        else
            partialUiJsonStyles[targetKey] = appliedById
        end
    end
    pushHotReloadEvent({
        ok = #failed == 0 and #missing == 0 and #updated > 0,
        kind = "ui_json",
        relPath = relPath,
        mode = #failed > 0 and "style_error" or #missing > 0 and "no_matching_widgets"
            or #updated > 0 and "in_place" or "no_layout_change",
        updatedWidgets = #updated,
        updatedNodeIds = updated,
        missingIds = missing,
        failures = failed,
    })
end

-- ============================================================================
-- Lightweight Game-Code NanoVG Sampler & Live Offset Hook
-- ============================================================================
local function isGameNvgCaller(level)
    if type(debug) ~= "table" or type(debug.getinfo) ~= "function" then return false, "", 0, "" end
    local info = debug.getinfo(level or 3, "Sln")
    if not info or type(info.source) ~= "string" then return false, "", 0, "" end
    local s = info.source
    if s:find("urhox-libs/UI", 1, true) or s:find("urhox-libs\\UI", 1, true) or s:find("__maker_live_dev", 1, true) then
        return false, "", 0, ""
    end
    local normFile = normalizeSourceFile(s)
    local line = tonumber(info.currentline) or 0
    local fnName = type(info.name) == "string" and info.name ~= "" and info.name or ""
    return true, normFile, line, fnName
end

local function nvgTopTransform()
    local n = #state.nvgStack
    if n == 0 then
        local t = { tx = 0, ty = 0, sx = 1, sy = 1 }
        state.nvgStack[1] = t
        return t
    end
    return state.nvgStack[n]
end

local function nvgNeedHook()
    return state.nvgInGameFrame and (
        state.nvgSampleRequested
        or next(state.nvgOverrides) ~= nil
        or next(state.nvgHidden) ~= nil
    )
end

local function recordNvgCall(subType, x, y, w, h, labelExtra)
    local isGame, file, line, fnName = isGameNvgCaller(4)
    if not isGame then return false, x, y, w, h end
    local siteKey = file .. ":" .. tostring(line)
    local count = (state.nvgFrameCounts[siteKey] or 0) + 1
    state.nvgFrameCounts[siteKey] = count
    local callKey = siteKey .. "#" .. tostring(count)
    local hidden = state.nvgHidden[callKey] == true
    local ov = state.nvgOverrides[callKey]
    local nx, ny, nw, nh = x, y, w, h
    if ov then
        nx = x + (tonumber(ov.dx) or 0)
        ny = y + (tonumber(ov.dy) or 0)
        nw = math.max(2, w + (tonumber(ov.dw) or 0))
        nh = math.max(2, h + (tonumber(ov.dh) or 0))
    end
    if state.nvgSampleRequested and #state.nvgFrameItems < 96 then
        local tr = nvgTopTransform()
        local sx = tr.tx + nx * tr.sx
        local sy = tr.ty + ny * tr.sy
        local sw = nw * math.abs(tr.sx)
        local sh = nh * math.abs(tr.sy)
        if (sw >= 8 and sh >= 8) or (ov and sw > 0 and sh > 0) then
            local dedupKey = subType .. ":" .. tostring(math.floor(sx + 0.5)) .. "," .. tostring(math.floor(sy + 0.5)) .. "," .. tostring(math.floor(sw + 0.5)) .. "," .. tostring(math.floor(sh + 0.5))
            if not state.nvgFrameSeen[dedupKey] then
                state.nvgFrameSeen[dedupKey] = true
                local baseName = (type(labelExtra) == "string" and labelExtra ~= "")
                    and labelExtra:sub(1, 24)
                    or (fnName ~= "" and (fnName .. " #" .. tostring(count)) or (subType .. " #" .. tostring(count)))
                state.nvgFrameItems[#state.nvgFrameItems + 1] = {
                    id = "nvg:" .. callKey,
                    callKey = callKey,
                    kind = "nvg",
                    origin = "nvg",
                    type = subType,
                    name = baseName,
                    group = fnName ~= "" and fnName or siteKey,
                    visible = not hidden,
                    tempHidden = hidden,
                    hasVisual = true,
                    isTransparentShell = false,
                    source = { file = file, line = line },
                    rect = { x = sx, y = sy, w = sw, h = sh },
                    scale = { x = tr.sx, y = tr.sy },
                    offset = ov and { dx = ov.dx or 0, dy = ov.dy or 0, dw = ov.dw or 0, dh = ov.dh or 0 } or { dx = 0, dy = 0, dw = 0, dh = 0 },
                }
            end
        end
    end
    return hidden, nx, ny, nw, nh
end

local function installNvgHooks()
    if state.nvgHooked then return end
    local origBegin = rawget(_G, "nvgBeginFrame")
    if type(origBegin) ~= "function" then return end
    state.nvgHooked = true
    local origEnd = rawget(_G, "nvgEndFrame")
    local origSave = rawget(_G, "nvgSave")
    local origRestore = rawget(_G, "nvgRestore")
    local origTranslate = rawget(_G, "nvgTranslate")
    local origScale = rawget(_G, "nvgScale")
    local origRect = rawget(_G, "nvgRect")
    local origRoundedRect = rawget(_G, "nvgRoundedRect")
    local origCircle = rawget(_G, "nvgCircle")
    local origText = rawget(_G, "nvgText")
    local origImgPat = rawget(_G, "nvgImagePattern")

    rawset(_G, "nvgBeginFrame", function(ctx, w, h, dpr, ...)
        if state.externalMode or state.nvgSampleRequested or next(state.nvgOverrides) ~= nil or next(state.nvgHidden) ~= nil then
            local isGame = isGameNvgCaller(3)
            state.nvgInGameFrame = isGame
            if isGame then
                state.nvgViewport = { w = tonumber(w) or 0, h = tonumber(h) or 0 }
                state.nvgStack = { { tx = 0, ty = 0, sx = 1, sy = 1 } }
                state.nvgFrameCounts = {}
                if state.nvgSampleRequested then
                    state.nvgFrameItems = {}
                    state.nvgFrameSeen = {}
                end
            end
        else
            state.nvgInGameFrame = false
        end
        return origBegin(ctx, w, h, dpr, ...)
    end)

    if type(origEnd) == "function" then
        rawset(_G, "nvgEndFrame", function(ctx, ...)
            if state.nvgInGameFrame then
                if state.nvgSampleRequested then
                    state.nvgCaptured = state.nvgFrameItems
                    state.nvgSampleCompleted = state.nvgSampleCommand
                    state.nvgSampleRequested = false
                end
                state.nvgInGameFrame = false
            end
            return origEnd(ctx, ...)
        end)
    end

    if type(origSave) == "function" then
        rawset(_G, "nvgSave", function(ctx, ...)
            if nvgNeedHook() then
                local top = nvgTopTransform()
                state.nvgStack[#state.nvgStack + 1] = { tx = top.tx, ty = top.ty, sx = top.sx, sy = top.sy }
            end
            return origSave(ctx, ...)
        end)
    end

    if type(origRestore) == "function" then
        rawset(_G, "nvgRestore", function(ctx, ...)
            if nvgNeedHook() and #state.nvgStack > 1 then
                state.nvgStack[#state.nvgStack] = nil
            end
            return origRestore(ctx, ...)
        end)
    end

    if type(origTranslate) == "function" then
        rawset(_G, "nvgTranslate", function(ctx, tx, ty, ...)
            if nvgNeedHook() then
                local top = nvgTopTransform()
                top.tx = top.tx + (tonumber(tx) or 0) * top.sx
                top.ty = top.ty + (tonumber(ty) or 0) * top.sy
            end
            return origTranslate(ctx, tx, ty, ...)
        end)
    end

    if type(origScale) == "function" then
        rawset(_G, "nvgScale", function(ctx, sx, sy, ...)
            if nvgNeedHook() then
                local top = nvgTopTransform()
                top.sx = top.sx * (tonumber(sx) or 1)
                top.sy = top.sy * (tonumber(sy) or tonumber(sx) or 1)
            end
            return origScale(ctx, sx, sy, ...)
        end)
    end

    if type(origRect) == "function" then
        rawset(_G, "nvgRect", function(ctx, x, y, w, h, ...)
            if nvgNeedHook() then
                local hidden, nx, ny, nw, nh = recordNvgCall("NVGRect", tonumber(x) or 0, tonumber(y) or 0, tonumber(w) or 0, tonumber(h) or 0, nil)
                if hidden then return end
                return origRect(ctx, nx, ny, nw, nh, ...)
            end
            return origRect(ctx, x, y, w, h, ...)
        end)
    end

    if type(origRoundedRect) == "function" then
        rawset(_G, "nvgRoundedRect", function(ctx, x, y, w, h, r, ...)
            if nvgNeedHook() then
                local hidden, nx, ny, nw, nh = recordNvgCall("NVGRoundRect", tonumber(x) or 0, tonumber(y) or 0, tonumber(w) or 0, tonumber(h) or 0, nil)
                if hidden then return end
                return origRoundedRect(ctx, nx, ny, nw, nh, r, ...)
            end
            return origRoundedRect(ctx, x, y, w, h, r, ...)
        end)
    end

    if type(origCircle) == "function" then
        rawset(_G, "nvgCircle", function(ctx, cx, cy, r, ...)
            if nvgNeedHook() then
                local rad = tonumber(r) or 0
                local hidden, nx, ny, nw = recordNvgCall("NVGCircle", (tonumber(cx) or 0) - rad, (tonumber(cy) or 0) - rad, rad * 2, rad * 2, nil)
                if hidden then return end
                local nr = nw * 0.5
                return origCircle(ctx, nx + nr, ny + nr, nr, ...)
            end
            return origCircle(ctx, cx, cy, r, ...)
        end)
    end

    if type(origText) == "function" then
        rawset(_G, "nvgText", function(ctx, x, y, str, ...)
            if nvgNeedHook() then
                local txt = tostring(str or "")
                local estW = math.max(24, #txt * 11)
                local hidden, nx, ny = recordNvgCall("NVGText", tonumber(x) or 0, (tonumber(y) or 0) - 18, estW, 24, txt)
                if hidden then return 0 end
                return origText(ctx, nx, ny + 18, str, ...)
            end
            return origText(ctx, x, y, str, ...)
        end)
    end

    if type(origImgPat) == "function" then
        rawset(_G, "nvgImagePattern", function(ctx, ox, oy, ex, ey, angle, img, alpha, ...)
            if nvgNeedHook() then
                local hidden, nx, ny, nw, nh = recordNvgCall("NVGImage", tonumber(ox) or 0, tonumber(oy) or 0, tonumber(ex) or 0, tonumber(ey) or 0, nil)
                if hidden then return origImgPat(ctx, nx, ny, nw, nh, angle, img, 0, ...) end
                return origImgPat(ctx, nx, ny, nw, nh, angle, img, alpha, ...)
            end
            return origImgPat(ctx, ox, oy, ex, ey, angle, img, alpha, ...)
        end)
    end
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
            elseif cmd.type == "ui.temp_hide" and type(cmd.nodeId) == "string" then
                local w = state.widgetById[cmd.nodeId]
                if w then
                    setWidgetTempHidden(w, cmd.hidden == true)
                    changed = true
                end
            elseif cmd.type == "ui.restore_temp_hidden" then
                restoreAllTempHidden()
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
                    applyWidgetPatch(w, cmd.props or {}, true, cmd.removeKeys)
                    changed = true
                end
            elseif cmd.type == "nvg.patch" and type(cmd.callKey) == "string" then
                state.nvgOverrides[cmd.callKey] = {
                    dx = tonumber(cmd.dx) or 0,
                    dy = tonumber(cmd.dy) or 0,
                    dw = tonumber(cmd.dw) or 0,
                    dh = tonumber(cmd.dh) or 0,
                }
                state.nvgSampleRequested = true
                changed = true
            elseif cmd.type == "nvg.revert" then
                if cmd.all then
                    state.nvgOverrides = {}
                elseif type(cmd.callKey) == "string" then
                    state.nvgOverrides[cmd.callKey] = nil
                end
                state.nvgSampleRequested = true
                changed = true
            elseif cmd.type == "nvg.temp_hide" and type(cmd.callKey) == "string" then
                state.nvgHidden[cmd.callKey] = cmd.hidden == true or nil
                state.nvgSampleRequested = true
                changed = true
            elseif cmd.type == "nvg.sample" then
                state.nvgSampleRequested = true
                state.nvgSampleCommand = cmd.seq
                changed = true
            elseif cmd.type == "nvg.temp_hide_batch" and type(cmd.callKeys) == "table" then
                local h = cmd.hidden == true or nil
                for _, ck in ipairs(cmd.callKeys) do
                    if type(ck) == "string" then state.nvgHidden[ck] = h end
                end
                state.nvgSampleRequested = true
                changed = true
            elseif cmd.type == "lua.hotreload" or cmd.type == "ui_json.hotreload" then
                state.fileEvent = cmd
                local reload = cmd.type == "lua.hotreload" and hotReloadLua or hotReloadUiJson
                local okReload, err = pcall(reload, cmd.relPath, cmd.content, cmd.previousContent)
                if not okReload then
                    pushHotReloadEvent({ ok = false, kind = cmd.type == "lua.hotreload" and "lua" or "ui_json",
                        relPath = cmd.relPath, mode = "runtime_error", error = tostring(err) })
                end
                state.fileEvent = nil
                changed = true
            end
        end
    end
    return changed
end

function Bridge.PreInit()
    UI_INSPECTOR_ENABLED = true
    installNvgHooks()
    if not state.requireHooked then
        local origRequire = rawget(_G, "require")
        if type(origRequire) == "function" then
            state.requireHooked = true
            rawset(_G, "require", function(modName, ...)
                local res = origRequire(modName, ...)
                if type(modName) == "string" and res ~= nil then
                    state.loadedModules[modName] = res
                    if type(res) == "table" then
                        hookUiJsonLoader(res)
                    end
                end
                return res
            end)
        end
    end
end

function Bridge.Start()
    if state.started then return end
    state.started = true
    installNvgHooks()
    local uiMod = getUIModule()
    if uiMod then hookUiJsonLoader(uiMod) end
    for _, loaded in pairs(state.loadedModules) do
        if type(loaded) == "table" then hookUiJsonLoader(loaded) end
    end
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
