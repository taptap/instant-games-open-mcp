-- SpriteStackTopDown.lua
-- Reusable UrhoX module for top-down 45° sprite stacking (player real-time stack, 0.52 layer step).
local M = {}

local function makePixelMaterial(texPath)
    local mat = Material:new()
    mat:SetTechnique(0, cache:GetResource("Technique", "Techniques/DiffAlpha.xml"))
    local tex = cache:GetResource("Texture2D", texPath)
    if tex then
        tex:SetFilterMode(FILTER_NEAREST)
        tex:SetNumLevels(1)
        mat:SetTexture(TU_DIFFUSE, tex)
    end
    mat:SetShaderParameter("MatDiffColor", Variant(Color(1, 1, 1, 1)))
    mat:SetCullMode(CULL_NONE)
    return mat
end

--- Create a stacked 2.5D top-down entity from per-layer PNGs (bottom -> top).
-- @param parent Node
-- @param opts table { slicePaths: string[], width: number, length: number, layerStep?: number }
function M.create(parent, opts)
    local root = parent:CreateChild(opts.name or "TopDownStacked")
    local step = opts.layerStep or 0.052 -- matches 0.52 px ratio at 10 px/unit
    local w = opts.width or 1.4
    local l = opts.length or 2.2
    local plane = cache:GetResource("Model", "Models/Plane.mdl")

    local layers = {}
    for i, texPath in ipairs(opts.slicePaths) do
        local node = root:CreateChild("Layer_" .. i)
        node.position = Vector3(0, (i - 1) * step, 0)
        node.scale = Vector3(w, 1, l)
        local sm = node:CreateComponent("StaticModel")
        sm.model = plane
        sm:SetMaterial(makePixelMaterial(texPath))
        layers[i] = node
    end

    return {
        root = root,
        layers = layers,
        setYaw = function(deg)
            root.rotation = Quaternion(0, deg, 0)
        end,
        setExplode = function(amount)
            local s = step * (1 + (amount or 0) * 3.5)
            for i, node in ipairs(layers) do
                node.position = Vector3(0, (i - 1) * s, 0)
            end
        end,
    }
end

return M
