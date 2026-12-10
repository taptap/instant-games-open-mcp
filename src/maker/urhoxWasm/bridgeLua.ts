export const MAKER_WASM_BRIDGE_MODULE = 'maker/wasm-bridge';
export const MAKER_WASM_BRIDGE_FS_PATH = `${MAKER_WASM_BRIDGE_MODULE}.lua`;

/** Build the Lua module that reads commands and emits events for a WASM preview session. */
export function buildMakerWasmBridgeLua(): string {
  return String.raw`local Bridge = {}
local commandFile = "maker_bridge_in.json"
local commandPaths = {
  "/" .. commandFile,
  "/Data/" .. commandFile,
  "/Res/" .. commandFile,
  "/tmp/" .. commandFile,
  commandFile,
  "Data/" .. commandFile,
}
local seenLines, lastSeq = {}, nil

local json = _G.cjson
if type(json) ~= "table" then
  local ok, module = pcall(require, "cjson")
  if ok then json = module end
end

local function readEngineFile(file)
  if not file then return nil end
  local ok, text = pcall(function() return file:ReadString() end)
  pcall(function() file:Close() end)
  if ok and type(text) == "string" then return text end
end

function Bridge.readText(path)
  local ok, file = pcall(function() return cache:GetFile(path) end)
  if ok then return readEngineFile(file) end
end

local function lastNonEmptyLine(text)
  if not text then return nil end
  local last
  for line in text:gmatch("[^\r\n]+") do
    if line:find("%S") then last = line end
  end
  return last
end

local function acceptCommand(text, source)
  local line = lastNonEmptyLine(text)
  if not line or line == seenLines[source] then return nil end
  seenLines[source] = line
  local ok, message = pcall(json.decode, line)
  if not ok or type(message) ~= "table" or type(message.seq) ~= "number"
      or message.payload == nil or (lastSeq and message.seq <= lastSeq) then
    return nil
  end
  lastSeq = message.seq
  return { seq = message.seq, payload = message.payload }
end

local function readDirect(path)
  if fileSystem and not fileSystem:FileExists(path) then return nil end
  return readEngineFile(File(path, FILE_READ))
end

function Bridge.poll()
  if type(json) ~= "table" or type(json.decode) ~= "function" then return nil end
  if File and FILE_READ ~= nil then
    for _, path in ipairs(commandPaths) do
      local ok, text = pcall(readDirect, path)
      if ok then
        local message = acceptCommand(text, "file:" .. path)
        if message then return message end
      end
    end
  end
  if io and io.open then
    for _, path in ipairs(commandPaths) do
      local ok, file = pcall(io.open, path, "rb")
      if ok and file then
        local readOk, text = pcall(function() return file:read("*a") end)
        pcall(function() file:close() end)
        if readOk then
          local message = acceptCommand(text, "io:" .. path)
          if message then return message end
        end
      end
    end
  end
  if cache then
    local ok, exists = pcall(function() return cache:Exists(commandFile) end)
    if ok and exists then return acceptCommand(Bridge.readText(commandFile), "cache") end
  end
end

function Bridge.pollPayload()
  local message = Bridge.poll()
  if message then return message.payload, message.seq end
  return nil
end

function Bridge.emit(event)
  if type(json) ~= "table" or type(json.encode) ~= "function" then
    return false, "cjson.encode is unavailable"
  end
  local ok, encoded, err = pcall(json.encode, event)
  if not ok then return false, encoded end
  if type(encoded) ~= "string" then return false, err or "cjson.encode returned no string" end
  print("__MAKER_WASM_EVENT__:" .. encoded)
  return true
end

function Bridge.params()
  return _G.MAKER_WASM_PARAMS or {}
end

function Bridge.reset()
  seenLines, lastSeq = {}, nil
end

return Bridge
`;
}
