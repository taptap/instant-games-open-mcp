-- SideStackVehicle.lua
-- Reusable UrhoX native 2.5D side-view stacked vehicle with independently rotating separated wheels.
-- Uses Models/Plane.mdl + built-in Techniques/DiffAlpha.xml (macOS Metal 1.40.1 safe).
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

--- Create a side-view 2.5D vehicle with Z-stacked chassis slices and 4 independent spinning wheels.
-- @param parent Node
-- @param opts table { bodySlices: string[], wheelSlices: string[], bodyW?: number, bodyH?: number, bodyDepth?: number, wheelSize?: number, axleXs?: number[], wheelY?: number }
function M.create(parent, opts)
    local root = parent:CreateChild(opts.name or "SideStackVehicle")
    local plane = cache:GetResource("Model", "Models/Plane.mdl")
    local bodyW = opts.bodyW or 3.6
    local bodyH = opts.bodyH or 1.6
    local bodyDepth = opts.bodyDepth or 1.4
    local wheelSize = opts.wheelSize or 0.68
    local axleXs = opts.axleXs or { -1.05, 1.05 }
    local wheelY = opts.wheelY or (wheelSize * 0.5)

    local bodyNodes = {}
    local n = #opts.bodySlices
    for i, texPath in ipairs(opts.bodySlices) do
        local node = root:CreateChild("BodySlice_" .. i)
        local t = n > 1 and ((i - 1) / (n - 1) - 0.5) or 0 -- +0.5 far -> -0.5 near
        node.position = Vector3(0, bodyH * 0.5, -t * bodyDepth)
        node.rotation = Quaternion(-90, 0, 0) -- Plane faces -Z camera
        node.scale = Vector3(bodyW, 1, bodyH)
        local sm = node:CreateComponent("StaticModel")
        sm.model = plane
        sm:SetMaterial(makePixelMaterial(texPath))
        bodyNodes[i] = { node = node, t = t }
    end

    local wheelPivots = {}
    local halfZ = bodyDepth * 0.46
    for _, sideSign in ipairs({ 1, -1 }) do
        for ai, ax in ipairs(axleXs) do
            local pivot = root:CreateChild("Wheel_" .. (sideSign > 0 and "Far_" or "Near_") .. ai)
            pivot.position = Vector3(ax, wheelY, sideSign * halfZ)
            for s, wPath in ipairs(opts.wheelSlices) do
                local sl = pivot:CreateChild("Slice_" .. s)
                local localZ = (sideSign > 0 and (s - 2.5) or (2.5 - s)) * 0.08
                sl.position = Vector3(0, 0, localZ)
                sl.rotation = Quaternion(-90, 0, 0)
                sl.scale = Vector3(wheelSize, 1, wheelSize)
                local sm = sl:CreateComponent("StaticModel")
                sm.model = plane
                sm:SetMaterial(makePixelMaterial(wPath))
            end
            table.insert(wheelPivots, { node = pivot, side = sideSign, ax = ax })
        end
    end

    local wheelAngle = 0
    return {
        root = root,
        update = function(dx)
            wheelAngle = wheelAngle + (dx / math.max(0.1, wheelSize * 0.5)) * (180 / math.pi)
            for _, wp in ipairs(wheelPivots) do
                wp.node.rotation = Quaternion(0, 0, -wheelAngle)
            end
        end,
        setExplode = function(amount)
            local factor = 1 + (amount or 0) * 2.4
            for _, b in ipairs(bodyNodes) do
                b.node.position = Vector3(0, bodyH * 0.5 + (amount or 0) * 0.45, -b.t * bodyDepth * factor)
            end
            for _, wp in ipairs(wheelPivots) do
                wp.node.position = Vector3(wp.ax, wheelY, wp.side * halfZ * (1 + (amount or 0) * 1.8))
            end
        end,
    }
end

return M
