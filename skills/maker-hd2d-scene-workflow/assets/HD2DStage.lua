-- HD2DStage.lua
-- Out-of-the-box UrhoX native 6-layer HD-2D parallax, Zone layered fog & real-time lighting stage.
-- Includes macOS Metal 1.40.1 safe RenderPath configuration (no BloomHDR + blend_mix black screen).
local M = {}

local function makeLayerMaterial(texPath, techPath, emissiveTexPath)
    local mat = Material:new()
    mat:SetTechnique(0, cache:GetResource("Technique", techPath or "Techniques/DiffAlpha.xml"))
    local tex = cache:GetResource("Texture2D", texPath)
    if tex then
        tex:SetFilterMode(FILTER_NEAREST)
        tex:SetNumLevels(1)
        tex:SetAddressMode(COORD_U, ADDRESS_WRAP)
        tex:SetAddressMode(COORD_V, ADDRESS_CLAMP)
        mat:SetTexture(TU_DIFFUSE, tex)
    end
    if emissiveTexPath then
        local etex = cache:GetResource("Texture2D", emissiveTexPath)
        if etex then
            etex:SetFilterMode(FILTER_NEAREST)
            etex:SetNumLevels(1)
            mat:SetTexture(TU_EMISSIVE, etex)
        end
    end
    mat:SetShaderParameter("MatDiffColor", Variant(Color(1, 1, 1, 1)))
    mat:SetCullMode(CULL_NONE)
    return mat
end

--- Disable HDR/post-process passes known to clash with blend_mix on macOS Metal 1.40.1.
function M.configureSafeRenderPath(viewport)
    if not viewport or not viewport.renderPath then return end
    local rp = viewport.renderPath:Clone()
    for _, tag in ipairs({ "FXAA2", "AutoExposure", "DOF", "BloomHDR", "BloomHDRBlurH", "BloomHDRBlurV" }) do
        rp:SetEnabled(tag, false)
    end
    viewport.renderPath = rp
end

--- Build a 6-layer HD-2D parallax stage with Zone layered fog and street point lights.
-- @param scene Scene
-- @param viewport Viewport
-- @param cfg table { layers: Array<{ name, tex, z, width, height, y, tech?, emissiveTex? }>, fogColor?, fogStart?, fogEnd?, ambientColor?, lampXs? }
function M.create(scene, viewport, cfg)
    M.configureSafeRenderPath(viewport)

    local zoneNode = scene:CreateChild("HD2DZone")
    local zone = zoneNode:CreateComponent("Zone")
    zone.boundingBox = BoundingBox(Vector3(-500, -100, -100), Vector3(500, 200, 200))
    zone.ambientSource = AMBIENT_COLOR
    zone.ambientColor = cfg.ambientColor or Color(0.24, 0.30, 0.44)
    zone.fogColor = cfg.fogColor or Color(0.08, 0.13, 0.24)
    zone.fogStart = cfg.fogStart or 20.0
    zone.fogEnd = cfg.fogEnd or 82.0

    local camNode = scene:CreateChild("HD2DCamera")
    camNode.position = Vector3(0, cfg.camY or 2.6, cfg.camZ or -13.0)
    local cam = camNode:CreateComponent("Camera")
    cam.fov = cfg.fov or 38.0
    cam.nearClip = 0.5
    cam.farClip = 140.0
    viewport.camera = cam

    local plane = cache:GetResource("Model", "Models/Plane.mdl")
    local layerNodes = {}
    for i, def in ipairs(cfg.layers or {}) do
        local node = scene:CreateChild(def.name or ("HD2D_Layer_" .. i))
        node.position = Vector3(0, def.y or 2.5, def.z or 0)
        node.rotation = Quaternion(-90, 0, 0)
        node.scale = Vector3(def.width or 48, 1, def.height or 12)
        local sm = node:CreateComponent("StaticModel")
        sm.model = plane
        sm:SetMaterial(makeLayerMaterial(def.tex, def.tech, def.emissiveTex))
        layerNodes[i] = node
    end

    local lamps = {}
    for i, lx in ipairs(cfg.lampXs or { -12, 0, 12, 24 }) do
        local ln = scene:CreateChild("StreetLamp_" .. i)
        ln.position = Vector3(lx, 4.2, -0.8)
        local light = ln:CreateComponent("Light")
        light.lightType = LIGHT_POINT
        light.color = Color(1.0, 0.78, 0.44)
        light.brightness = 2.4
        light.range = 10.5
        lamps[i] = light
    end

    return {
        zone = zone,
        cameraNode = camNode,
        camera = cam,
        layers = layerNodes,
        lamps = lamps,
        followX = function(targetX, dt, smooth)
            local pos = camNode.position
            local k = 1 - math.exp(-(smooth or 5.5) * dt)
            camNode.position = Vector3(pos.x + (targetX - pos.x) * k, pos.y, pos.z)
        end,
    }
end

return M
