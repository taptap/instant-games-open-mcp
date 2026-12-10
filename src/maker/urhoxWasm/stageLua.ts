export interface ParticleStageLuaConfig {
  title: string;
  effects: Array<{ id: string; label: string; path: string }>;
  defaultEffectId?: string;
  cameraMode?: '2d' | '3d';
  orbitMotion?: boolean;
  bgColor?: [number, number, number];
}

export function luaQuote(value: string): string {
  const escapes = new Map([
    ['\\', '\\\\'],
    ['"', '\\"'],
    ['\n', '\\n'],
    ['\r', '\\r'],
    ['\t', '\\t'],
  ]);
  let quoted = '"';
  for (const character of value) {
    const escaped = escapes.get(character);
    const code = character.charCodeAt(0);
    quoted +=
      escaped ?? (code < 0x20 || code === 0x7f ? '\\' + String(code).padStart(3, '0') : character);
  }
  return quoted + '"';
}

/**
 * Generate a neutral, self-contained UrhoX Lua entry script for previewing
 * CascadeParticleSystem (.effect) assets in the real UrhoX WASM engine.
 */
export function buildParticleStageLua(config: ParticleStageLuaConfig): string {
  const effectLines = config.effects.map(
    (entry) =>
      `    { id = ${luaQuote(entry.id)}, label = ${luaQuote(entry.label)}, path = ${luaQuote(entry.path)} },`
  );
  const bg = config.bgColor ?? [0.075, 0.082, 0.098];
  const initialIndex = Math.max(
    1,
    config.defaultEffectId
      ? config.effects.findIndex((e) => e.id === config.defaultEffectId) + 1
      : 1
  );

  return `-- TapTap Maker Neutral UrhoX Particle Preview Stage (Auto-Generated)
local STAGE_TITLE = ${luaQuote(config.title || 'UrhoX 粒子预览')}
local STAGE_EFFECTS = {
${effectLines.join('\n')}
}
local INITIAL_EFFECT_INDEX = ${initialIndex}
local CAMERA_MODE = ${luaQuote(config.cameraMode ?? '2d')}
local ORBIT_MOTION = ${config.orbitMotion ? 'true' : 'false'}
local BG_R, BG_G, BG_B = ${bg[0]}, ${bg[1]}, ${bg[2]}

local scene_ = nil
local cameraNode_ = nil
local camera_ = nil
local emitterHolder_ = nil
local activeInstance_ = nil
local activeIndex_ = INITIAL_EFFECT_INDEX
local statusText_ = nil

local yaw_ = 0.0
local pitch_ = 12.0
local distance_ = 6.0
local orthoSize_ = 5.5
local orbitTime_ = 0.0
local orbitEnabled_ = ORBIT_MOTION
local paused_ = false
local dragging_ = false
local lastMouseX_ = 0
local lastMouseY_ = 0

local function updateCameraTransform()
    if cameraNode_ == nil or camera_ == nil then return end
    if CAMERA_MODE == "2d" then
        camera_:SetOrthographic(true)
        camera_:SetOrthoSize(orthoSize_)
        cameraNode_:SetPosition(Vector3(0, 0, -10))
        cameraNode_:SetRotation(Quaternion(0, 0, 0))
    else
        camera_:SetOrthographic(false)
        camera_:SetFov(45.0)
        local rot = Quaternion(pitch_, yaw_, 0)
        local offset = rot * Vector3(0, 0, -distance_)
        cameraNode_:SetPosition(offset)
        cameraNode_:LookAt(Vector3(0, 0, 0))
    end
end

local function updateStatusLabel()
    if statusText_ == nil then return end
    local entry = STAGE_EFFECTS[activeIndex_]
    local name = entry and (entry.label .. " (" .. entry.path .. ")") or "未加载效果"
    local count = 0
    if activeInstance_ ~= nil then
        local ok, n = pcall(function() return activeInstance_:GetNumActiveParticles() end)
        if ok and n then count = n end
    end
    local modeTag = CAMERA_MODE == "2d" and "2D正交" or "3D透视"
    local orbitTag = orbitEnabled_ and "运动发射:开" or "运动发射:关"
    statusText_.text = string.format(
        "%s  |  %s  |  粒子:%d  |  %s  |  %s\\n[Space]重播  [M]运动测试  [C]2D/3D  [Tab]切换效果  [滚轮]缩放",
        STAGE_TITLE, name, count, modeTag, orbitTag
    )
end

local function spawnEffectByIndex(idx)
    if #STAGE_EFFECTS == 0 then return end
    activeIndex_ = ((idx - 1) % #STAGE_EFFECTS) + 1
    local entry = STAGE_EFFECTS[activeIndex_]
    if activeInstance_ ~= nil then
        pcall(function() activeInstance_:Deactivate() end)
        local instNode = nil
        pcall(function() instNode = activeInstance_:GetNode() end)
        if instNode ~= nil then instNode:Remove() end
        activeInstance_ = nil
    end
    if emitterHolder_ ~= nil then
        emitterHolder_:SetPosition(Vector3(0, 0, 0))
    end
    local sys = cache:GetResource("CascadeParticleSystem", entry.path)
    if sys == nil then
        print("[MakerParticleStage] ERROR: Failed to load CascadeParticleSystem: " .. entry.path)
        updateStatusLabel()
        return
    end
    activeInstance_ = CascadeParticle.SpawnEmitterAttached(
        sys,
        emitterHolder_,
        Vector3(0, 0, 0),
        Quaternion(0, 0, 0),
        Vector3(1, 1, 1),
        false,
        CASCADE_POOL_NONE,
        true
    )
    if activeInstance_ == nil then
        print("[MakerParticleStage] ERROR: SpawnEmitterAttached returned nil for: " .. entry.path)
    else
        print("[MakerParticleStage] Spawned effect: " .. entry.path)
    end
    updateStatusLabel()
end

function Start()
    if input ~= nil then
        input.mouseVisible = true
    end

    scene_ = Scene()
    scene_:CreateComponent("Octree")

    local zoneNode = scene_:CreateChild("Zone")
    local zone = zoneNode:CreateComponent("Zone")
    zone.boundingBox = BoundingBox(-500, 500)
    zone.ambientColor = Color(0.45, 0.45, 0.5)
    zone.fogColor = Color(BG_R, BG_G, BG_B)
    zone.fogStart = 200.0
    zone.fogEnd = 400.0

    local lightNode = scene_:CreateChild("DirectionalLight")
    lightNode.direction = Vector3(0.4, -0.8, 0.5)
    local light = lightNode:CreateComponent("Light")
    light.lightType = LIGHT_DIRECTIONAL
    light.brightness = 1.2

    emitterHolder_ = scene_:CreateChild("EmitterHolder")
    emitterHolder_:SetPosition(Vector3(0, 0, 0))

    cameraNode_ = scene_:CreateChild("Camera")
    camera_ = cameraNode_:CreateComponent("Camera")
    camera_.nearClip = 0.05
    camera_.farClip = 300.0
    updateCameraTransform()

    local viewport = Viewport:new(scene_, camera_)
    renderer:SetViewport(0, viewport)

    -- Minimal HUD text
    local font = cache:GetResource("Font", "Fonts/Anonymous Pro.ttf")
    if font == nil then
        font = cache:GetResource("Font", "Fonts/BlueHighway.ttf")
    end
    statusText_ = ui.root:CreateChild("Text")
    if font ~= nil then
        statusText_:SetFont(font, 13)
    end
    statusText_:SetAlignment(HA_LEFT, VA_BOTTOM)
    statusText_:SetPosition(16, -14)
    statusText_.color = Color(0.86, 0.91, 0.96, 0.92)

    SubscribeToEvent("Update", "HandleUpdate")
    SubscribeToEvent("KeyDown", "HandleKeyDown")
    SubscribeToEvent("MouseButtonDown", "HandleMouseDown")
    SubscribeToEvent("MouseButtonUp", "HandleMouseUp")
    SubscribeToEvent("MouseMove", "HandleMouseMove")
    SubscribeToEvent("MouseWheel", "HandleMouseWheel")

    spawnEffectByIndex(activeIndex_)
end

function HandleUpdate(eventType, eventData)
    local dt = eventData["TimeStep"]:GetFloat()
    if paused_ then return end
    if orbitEnabled_ and emitterHolder_ ~= nil then
        orbitTime_ = orbitTime_ + dt * 2.2
        local x = math.cos(orbitTime_) * 1.65
        local y = math.sin(orbitTime_ * 2.0) * 0.75
        emitterHolder_:SetPosition(Vector3(x, y, 0))
    end
    updateStatusLabel()
end

function HandleKeyDown(eventType, eventData)
    local key = eventData["Key"]:GetInt()
    if key == KEY_SPACE then
        if activeInstance_ ~= nil then
            activeInstance_:Activate(true)
        else
            spawnEffectByIndex(activeIndex_)
        end
    elseif key == KEY_M then
        orbitEnabled_ = not orbitEnabled_
        if not orbitEnabled_ and emitterHolder_ ~= nil then
            emitterHolder_:SetPosition(Vector3(0, 0, 0))
        end
        updateStatusLabel()
    elseif key == KEY_C then
        CAMERA_MODE = (CAMERA_MODE == "2d") and "3d" or "2d"
        updateCameraTransform()
        updateStatusLabel()
    elseif key == KEY_P then
        paused_ = not paused_
        if scene_ ~= nil then
            scene_.updateEnabled = not paused_
        end
    elseif key == KEY_TAB then
        spawnEffectByIndex(activeIndex_ + 1)
    elseif key >= KEY_1 and key <= KEY_9 then
        local target = key - KEY_1 + 1
        if target <= #STAGE_EFFECTS then
            spawnEffectByIndex(target)
        end
    end
end

function HandleMouseDown(eventType, eventData)
    local button = eventData["Button"]:GetInt()
    if button == MOUSEB_LEFT then
        dragging_ = true
        lastMouseX_ = input.mousePosition.x
        lastMouseY_ = input.mousePosition.y
    end
end

function HandleMouseUp(eventType, eventData)
    local button = eventData["Button"]:GetInt()
    if button == MOUSEB_LEFT then
        dragging_ = false
    end
end

function HandleMouseMove(eventType, eventData)
    if not dragging_ then return end
    local dx = eventData["DX"]:GetInt()
    local dy = eventData["DY"]:GetInt()
    if CAMERA_MODE == "3d" then
        yaw_ = yaw_ + dx * 0.35
        pitch_ = math.max(-80.0, math.min(80.0, pitch_ + dy * 0.35))
        updateCameraTransform()
    elseif emitterHolder_ ~= nil then
        local pos = emitterHolder_.position
        local factor = orthoSize_ / math.max(1, graphics.height)
        emitterHolder_:SetPosition(Vector3(pos.x + dx * factor, pos.y - dy * factor, 0))
    end
end

function HandleMouseWheel(eventType, eventData)
    local wheel = eventData["Wheel"]:GetInt()
    if CAMERA_MODE == "2d" then
        orthoSize_ = math.max(1.2, math.min(24.0, orthoSize_ - wheel * 0.45))
    else
        distance_ = math.max(1.5, math.min(30.0, distance_ - wheel * 0.5))
    end
    updateCameraTransform()
end
`;
}
