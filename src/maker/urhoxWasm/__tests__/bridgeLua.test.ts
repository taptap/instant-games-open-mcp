import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildMakerWasmBridgeLua,
  MAKER_WASM_BRIDGE_FS_PATH,
  MAKER_WASM_BRIDGE_MODULE,
} from '../bridgeLua.js';
import { UrhoXWasmSessionManager, type VirtualPackageFileEntry } from '../virtualPackage.js';
import { buildParticleStageLua } from '../stageLua.js';

const { lua, lauxlib, lualib, to_luastring } = require('fengari');

jest.mock('../cdnProxy.js', () => ({
  ...jest.requireActual('../cdnProxy.js'),
  getBaselineEngineResEntries: async () => [],
}));

function runLua(script: string) {
  const state = lauxlib.luaL_newstate();
  try {
    lualib.luaL_openlibs(state);
    const source = `
      local module = "${MAKER_WASM_BRIDGE_MODULE}"
      package.preload[module] = assert(load([=[${buildMakerWasmBridgeLua()}]=], "@${MAKER_WASM_BRIDGE_FS_PATH}"))
      ${script}
    `;
    const status = lauxlib.luaL_dostring(state, to_luastring(source));
    if (status !== lua.LUA_OK) throw new Error(lua.lua_tojsstring(state, -1));
  } finally {
    lua.lua_close(state);
  }
}

test('polls the cache with one path argument, scans NDJSON and deduplicates commands', () => {
  runLua(String.raw`
    local first = '{"seq":1,"payload":"first"}'
    local second = '{"seq":2,"payload":false}'
    local duplicateSeq = '{"seq":2,"payload":"duplicate"}'
    local third = '{"seq":3,"payload":{}}'
    local records = {
      [first] = {seq = 1, payload = "first"},
      [second] = {seq = 2, payload = false},
      [duplicateSeq] = {seq = 2, payload = "duplicate"},
      [third] = {seq = 3, payload = {}},
    }
    local text = first .. "\n\n" .. second .. "\r\n \t\n"
    local decodes, closes = 0, 0
    io = nil
    cjson = { decode = function(line)
      decodes = decodes + 1
      return assert(records[line], "invalid JSON")
    end }
    cache = {}
    function cache:Exists(...)
      assert(select("#", ...) == 1 and (...) == "maker_bridge_in.json")
      return true
    end
    function cache:GetFile(...)
      assert(select("#", ...) == 1 and (...) == "maker_bridge_in.json")
      return {
        ReadString = function() return text end,
        Close = function() closes = closes + 1 end,
      }
    end

    local Bridge = require(module)
    local message = assert(Bridge.poll())
    assert(message.seq == 2 and message.payload == false and closes == 1)
    assert(Bridge.poll() == nil and decodes == 1)

    text = duplicateSeq
    assert(Bridge.poll() == nil and decodes == 2)
    assert(Bridge.poll() == nil and decodes == 2)
    text = first
    assert(Bridge.poll() == nil)
    text = third .. "\ninvalid JSON\n"
    assert(Bridge.poll() == nil)
    text = third
    local payload, seq = Bridge.pollPayload()
    assert(type(payload) == "table" and seq == 3)
    assert(Bridge.pollPayload() == nil)
    Bridge.reset()
    assert(Bridge.poll().seq == 3)
    assert(closes == 9)
  `);
});

test('reads text safely and falls back to engine File in a sandbox without io', () => {
  runLua(`
    io = nil
    cjson = { decode = function(line)
      assert(line == '{"seq":1,"payload":"ok"}')
      return {seq = 1, payload = "ok"}
    end }
    local closed = 0
    local function open(text, readError)
      return {
        ReadString = function()
          if readError then error("read failed") end
          return text
        end,
        Close = function() closed = closed + 1 end,
      }
    end
    cache = { Exists = function() return false end }
    function cache:GetFile(...)
      assert(select("#", ...) == 1)
      local path = ...
      if path == "config.txt" then return open("contents") end
      if path == "broken.txt" then return open(nil, true) end
      if path == "denied.txt" then error("open failed") end
      assert(path == "missing.txt")
    end
    FILE_READ = 0
    local paths = {}
    File = setmetatable({}, { __call = function(_, ...)
      assert(select("#", ...) == 2)
      local path, mode = ...
      assert(mode == FILE_READ)
      paths[#paths + 1] = path
      if path == "Data/maker_bridge_in.json" then return open('{"seq":1,"payload":"ok"}') end
      error("file missing")
    end })

    local Bridge = require(module)
    assert(Bridge.readText("config.txt") == "contents")
    assert(Bridge.readText("missing.txt") == nil)
    assert(Bridge.readText("broken.txt") == nil)
    assert(Bridge.readText("denied.txt") == nil)
    assert(closed == 2)
    assert(Bridge.pollPayload() == "ok")
    assert(paths[1] == "/maker_bridge_in.json" and paths[#paths] == "Data/maker_bridge_in.json")
    assert(closed == 3)
    cache, File = nil, nil
    assert(Bridge.readText("missing.txt") == nil and Bridge.poll() == nil)
  `);
});

test('continues past stale and malformed mirrors to the newer command', () => {
  runLua(`
    io = nil
    FILE_READ = 0
    local function open(text)
      return {ReadString = function() return text end, Close = function() end}
    end
    local root, temporary = "1", nil
    cjson = { decode = function(line)
      local seq = assert(tonumber(line))
      return {seq = seq, payload = line}
    end }
    cache = {Exists = function() return true end, GetFile = function() return open("1") end}
    File = function(path)
      if path == "/maker_bridge_in.json" then return open(root) end
      if path == "/tmp/maker_bridge_in.json" then return open(temporary) end
    end
    local Bridge = require(module)
    assert(Bridge.poll().seq == 1)
    root = "invalid"
    temporary = "2"
    assert(Bridge.poll().seq == 2)
    root = "3"
    assert(Bridge.poll().seq == 3 and Bridge.poll() == nil)
  `);
});

test('reads an absolute MEMFS mirror when only io is available', () => {
  runLua(`
    local closed = false
    local record = '{"seq":1,"payload":"ok"}'
    cjson = { decode = function(line)
      assert(line == record)
      return {seq = 1, payload = "ok"}
    end }
    io = { open = function(path, mode)
      if path ~= "/tmp/maker_bridge_in.json" then return nil end
      assert(mode == "rb")
      return {
        read = function(_, format) assert(format == "*a"); return record end,
        close = function() closed = true end,
      }
    end }
    local Bridge = require(module)
    local payload, seq = Bridge.pollPayload()
    assert(payload == "ok" and seq == 1 and closed)
  `);
});

test('emits encoded events and exposes params without requiring io', () => {
  runLua(`
    io = nil
    package.preload.cjson = function()
      return { encode = function(event)
        if event == false then return "false" end
        if event == "invalid" then error("encoding failed") end
        if event == nil then return nil, "missing event" end
        assert(event.ready == true)
        return '{"ready":true}'
      end }
    end
    local events = {}
    print = function(line) events[#events + 1] = line end
    local Bridge = require(module)
    assert(next(Bridge.params()) == nil)
    MAKER_WASM_PARAMS = { enabled = false, scale = 2 }
    assert(Bridge.params() == MAKER_WASM_PARAMS)
    assert(Bridge.emit({ready = true}) == true)
    assert(Bridge.emit(false) == true)
    local ok, err = Bridge.emit("invalid")
    assert(ok == false and err:find("encoding failed", 1, true))
    ok, err = Bridge.emit(nil)
    assert(ok == false and err == "missing event")
    assert(#events == 2 and events[1] == '__MAKER_WASM_EVENT__:{"ready":true}')
    assert(events[2] == "__MAKER_WASM_EVENT__:false")
  `);
});

test('handles a missing cjson module', () => {
  runLua(`
    package.preload.cjson = function() error("unavailable") end
    print = function() error("unexpected event") end
    io = nil
    local Bridge = require(module)
    local ok, err = Bridge.emit({})
    assert(ok == false and type(err) == "string")
    assert(Bridge.poll() == nil)
  `);
});

test.each([
  ['built-in', undefined, undefined],
  ['disk', 'return { source = "disk" }', undefined],
  ['draft', undefined, 'return { source = "draft" }'],
  ['draft over disk', 'return { source = "disk" }', 'return { source = "draft" }'],
])('packages exactly one %s bridge for a project entry', async (_, disk, draft) => {
  const projectRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-bridge-')));
  const entry = 'main.lua';
  try {
    fs.mkdirSync(path.join(projectRoot, 'scripts/maker'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'scripts', entry), 'return 0');
    if (disk) fs.writeFileSync(path.join(projectRoot, 'scripts', MAKER_WASM_BRIDGE_FS_PATH), disk);

    const session = await new UrhoXWasmSessionManager().create({
      mode: 'project-entry',
      origin: 'http://127.0.0.1:9000',
      projectRoot,
      entry,
      extraFiles: draft ? [{ fsPath: MAKER_WASM_BRIDGE_FS_PATH, content: draft }] : undefined,
    });
    const files = JSON.parse(session.manifestJson).files as VirtualPackageFileEntry[];
    const bridges = files.filter((file) => file.fs_path === MAKER_WASM_BRIDGE_FS_PATH);
    expect(bridges).toHaveLength(1);
    const { uuid, hash, ext } = bridges[0];
    expect(session.assetsByKey.get(`${uuid}-${hash}${ext}`)?.buffer?.toString('utf8')).toBe(
      draft ?? disk ?? buildMakerWasmBridgeLua()
    );
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});

test('adds the bridge alongside an entry outside the project include list', async () => {
  const projectRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-bridge-')));
  try {
    fs.mkdirSync(path.join(projectRoot, 'scripts'));
    fs.writeFileSync(path.join(projectRoot, 'scripts/main.lua'), 'return 0');
    fs.writeFileSync(path.join(projectRoot, 'scripts/unused.lua'), 'return 1');
    const session = await new UrhoXWasmSessionManager().create({
      mode: 'project-entry',
      origin: 'http://127.0.0.1:9000',
      projectRoot,
      entry: 'main.lua',
      includeDirs: [],
    });
    const files = JSON.parse(session.manifestJson).files as VirtualPackageFileEntry[];
    expect(files.map((file) => file.fs_path)).toEqual(['main.lua', MAKER_WASM_BRIDGE_FS_PATH]);
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});

const escapedText = '路径\\"\n\r\t\x00\x016\x1f\x7f🚀';
const escapedTextBytes = Buffer.from(escapedText, 'utf8').join(', ');

test('round-trips control characters and UTF-8 in WASM entry parameter keys and values', async () => {
  const projectRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'maker-wasm-bridge-')));
  try {
    fs.mkdirSync(path.join(projectRoot, 'scripts'));
    fs.writeFileSync(path.join(projectRoot, 'scripts/main.lua'), '-- Original project entry\n');
    const session = await new UrhoXWasmSessionManager().create({
      mode: 'project-entry',
      origin: 'http://127.0.0.1:9000',
      projectRoot,
      entry: 'main.lua',
      params: { [escapedText]: escapedText, number: 42, flag: false },
    });
    const files = JSON.parse(session.manifestJson).files as VirtualPackageFileEntry[];
    const { uuid, hash, ext } = files.find(({ fs_path }) => fs_path === session.entry)!;
    const luaSource = session.assetsByKey.get(uuid + '-' + hash + ext)?.buffer?.toString('utf8');
    expect(luaSource).toBeDefined();
    runLua(
      luaSource +
        '\nlocal text = string.char(' +
        escapedTextBytes +
        ')\n' +
        'assert(MAKER_WASM_PARAMS[text] == text)\n' +
        'assert(MAKER_WASM_PARAMS.number == 42 and MAKER_WASM_PARAMS.flag == false)'
    );
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  }
});

test('round-trips control characters and UTF-8 in the particle Lua stage title and labels', () => {
  const stage = buildParticleStageLua({
    title: escapedText,
    effects: [{ id: 'demo', label: escapedText, path: 'Effects/Demo.effect' }],
  });
  runLua(
    stage +
      '\nlocal text = string.char(' +
      escapedTextBytes +
      ')\n' +
      'assert(STAGE_TITLE == text and STAGE_EFFECTS[1].label == text)'
  );
});
