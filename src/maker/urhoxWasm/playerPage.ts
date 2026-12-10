import {
  LOCAL_WASM_CDN_ROUTE_PREFIX,
  OFFICIAL_WASM_CDN_ORIGIN,
  OFFICIAL_WASM_CDN_PREFIX,
} from './cdnProxy.js';

export interface WasmPlayerPageOptions {
  title: string;
  sessionId?: string;
  effects?: Array<{ id: string; label: string; path: string }>;
  embed?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render the console-hosted UrhoX official WASM + WebGL2 player page.
 * Preserves the exact DOM IDs expected by TapTap Maker's official `web/src/index.min.js`
 * while transparently proxying `tapcode-sce.spark.xd.com/src/` requests through the local
 * disk-cached `/api/urhox-wasm/cdn/` endpoint.
 */
export function renderUrhoXWasmPlayerHtml(options: WasmPlayerPageOptions): string {
  const safeTitle = escapeHtml(options.title || 'UrhoX WASM 实时预览');
  const officialBase = OFFICIAL_WASM_CDN_ORIGIN + OFFICIAL_WASM_CDN_PREFIX;
  const mp4Muxer = 'web/libs/mp4-muxer.mjs';
  const importMap = JSON.stringify({
    imports: { [officialBase + mp4Muxer]: LOCAL_WASM_CDN_ROUTE_PREFIX + mp4Muxer },
  });
  const effectsJson = JSON.stringify(options.effects ?? []).replace(/</g, '\\u003c');

  const sessionJson = JSON.stringify(options.sessionId ?? '').replace(/</g, '\u003c');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<title>${safeTitle} · UrhoX WASM</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #131519;
    color: #e6ecf5;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
    user-select: none;
  }
  #canvas {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    display: block;
    background: #131519;
    border: 0;
    outline: none;
  }
  #loading-screen {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 14px;
    background: radial-gradient(circle at 50% 45%, #1c2028 0%, #0f1116 100%);
    z-index: 10000;
    transition: opacity 0.45s ease-out;
  }
  #loading-screen.hidden {
    opacity: 0;
    pointer-events: none;
  }
  #loading-logo {
    width: 160px;
    height: auto;
    opacity: 0.9;
  }
  #loading-container {
    width: min(360px, 78vw);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  #loading-progress-bg {
    width: 100%;
    height: 6px;
    border-radius: 999px;
    background: rgba(255,255,255,0.12);
    overflow: hidden;
  }
  #loading-progress-bar {
    height: 100%;
    width: 4%;
    background: linear-gradient(90deg, #00d9c5 0%, #38bdf8 100%);
    border-radius: 999px;
    transition: width 0.15s ease-out;
  }
  #loading-status {
    font-size: 13px;
    color: rgba(230,236,245,0.92);
    text-align: center;
  }
  #loading-percent {
    font-size: 12px;
    color: rgba(230,236,245,0.62);
    font-variant-numeric: tabular-nums;
  }
  #wasm-hud {
    position: fixed;
    top: 10px;
    right: 12px;
    z-index: 10002;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border-radius: 10px;
    background: rgba(18, 21, 27, 0.82);
    border: 1px solid rgba(255, 255, 255, 0.1);
    backdrop-filter: blur(10px);
    font-size: 12px;
  }
  #wasm-hud[hidden] { display: none; }
  .wasm-pill {
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(0, 217, 197, 0.14);
    border: 1px solid rgba(0, 217, 197, 0.35);
    color: #5eead4;
    font-weight: 600;
    font-size: 11px;
  }
  .wasm-btn {
    height: 26px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid rgba(255,255,255,0.14);
    background: rgba(255,255,255,0.06);
    color: #e6ecf5;
    font-size: 11.5px;
    cursor: pointer;
  }
  .wasm-btn:hover {
    background: rgba(255,255,255,0.12);
    border-color: rgba(0,217,197,0.45);
  }
  #wasm-error-banner {
    display: none;
    position: fixed;
    bottom: 14px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 20001;
    padding: 8px 14px;
    border-radius: 8px;
    background: rgba(127, 29, 29, 0.92);
    border: 1px solid rgba(248, 113, 113, 0.45);
    color: #fecaca;
    font-size: 12px;
    max-width: 85vw;
  }
  #watermark-logo, #version-info { display: none; }
  #dialog-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.72);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 20000;
    opacity: 0;
    visibility: hidden;
  }
  #dialog-overlay.visible { opacity: 1; visibility: visible; }
  #dialog-box {
    min-width: 280px;
    max-width: 440px;
    padding: 20px;
    border-radius: 12px;
    background: #1b1f27;
    border: 1px solid rgba(255,255,255,0.12);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  #dialog-title { margin: 0; font-size: 15px; }
  #dialog-message { margin: 0; font-size: 13px; color: #cbd5e1; line-height: 1.5; }
  #dialog-buttons { display: flex; justify-content: flex-end; gap: 8px; }
  .dialog-btn {
    padding: 6px 14px;
    border-radius: 6px;
    border: 1px solid rgba(255,255,255,0.15);
    background: #00d9c5;
    color: #091014;
    font-weight: 600;
    cursor: pointer;
  }
  #dialog-cancel.hidden { display: none; }
</style>
</head>
<body oncontextmenu="return false;">
<div id="loading-screen">
  <img id="loading-logo" src="${LOCAL_WASM_CDN_ROUTE_PREFIX}web/src/LogoLarge.png" alt="TapTap Maker" onerror="this.style.display='none'">
  <div id="loading-container">
    <div id="loading-progress-bg"><div id="loading-progress-bar"></div></div>
    <div id="loading-status">正在启动官方 UrhoX WASM 引擎…</div>
    <div id="loading-percent">0%</div>
  </div>
</div>
<canvas id="canvas"></canvas>
<div id="wasm-hud">
  <span class="wasm-pill" id="wasm-mode-pill">UrhoX WASM</span>
  <button type="button" class="wasm-btn" id="btn-replay" title="重播粒子 (Space)">重播</button>
  <button type="button" class="wasm-btn" id="btn-orbit" title="切换运动发射测试拖尾 (M)">运动测试</button>
  <button type="button" class="wasm-btn" id="btn-camera" title="切换 2D 正交 / 3D 透视 (C)">2D / 3D</button>
  <button type="button" class="wasm-btn" id="btn-reload" title="重新加载当前 WASM 视口">刷新</button>
</div>
<div id="wasm-error-banner"></div>
<img id="watermark-logo" src="${LOCAL_WASM_CDN_ROUTE_PREFIX}web/src/Logo.png" alt="" onerror="this.style.display='none'">
<div id="dialog-overlay">
  <div id="dialog-box">
    <h2 id="dialog-title">提示</h2>
    <p id="dialog-message"></p>
    <div id="dialog-buttons">
      <button id="dialog-confirm" class="dialog-btn">确定</button>
      <button id="dialog-cancel" class="dialog-btn hidden">取消</button>
    </div>
  </div>
</div>
<script>
(function () {
  var OFFICIAL_PREFIX = ${JSON.stringify(officialBase)};
  var LOCAL_PREFIX = location.origin + ${JSON.stringify(LOCAL_WASM_CDN_ROUTE_PREFIX)};
  var EFFECTS = ${effectsJson};

  var sessionId = ${sessionJson};
  var bridgeProtocol = 'maker-wasm-player-v1';
  var bridgeSeq = 0;
  var bridgePending;
  var bridgeReady = false;
  var loadingScreen = document.getElementById('loading-screen');

  function postBridge(type, fields) {
    if (sessionId && window.parent !== window) {
      window.parent.postMessage(Object.assign({ protocol: bridgeProtocol, type: type, sessionId: sessionId }, fields), location.origin);
    }
  }

  function acknowledgeCommand(commandId, error) {
    if (!commandId) return;
    postBridge('maker-wasm-command-ack', { commandId: commandId, error: error });
  }

  function writeBridgeFile(fs, filePath, content) {
    try { if (typeof fs.truncate === 'function') fs.truncate(filePath, 0); } catch (_) {}
    try { if (typeof fs.unlink === 'function') fs.unlink(filePath); } catch (_) {}
    // Append trailing newline so even Emscripten builds whose custom FS.writeFile appends
    // stay valid NDJSON (consumer parses the last non-empty line).
    fs.writeFile(filePath, String(content) + '\\n');
  }

  function flushBridge() {
    var fs = window.Module && window.Module.FS;
    if (!fs || typeof fs.writeFile !== 'function') return;
    if (bridgePending !== undefined) {
      var pending = bridgePending;
      bridgePending = undefined;
      try {
        writeBridgeFile(fs, '/maker_bridge_in.json', pending.content);
        try { writeBridgeFile(fs, '/Data/maker_bridge_in.json', pending.content); } catch (_) {}
        try { writeBridgeFile(fs, '/Res/maker_bridge_in.json', pending.content); } catch (_) {}
        try { writeBridgeFile(fs, '/tmp/maker_bridge_in.json', pending.content); } catch (_) {}
        acknowledgeCommand(pending.commandId);
      } catch (_) {
        acknowledgeCommand(pending.commandId, 'WASM 命令写入 MEMFS 失败。');
      }
    }
    if (!bridgeReady && (!loadingScreen || loadingScreen.hidden || loadingScreen.classList.contains('hidden'))) {
      bridgeReady = true;
      postBridge('maker-wasm-ready');
    }
  }

  if (sessionId && window.parent !== window) {
    postBridge('maker-wasm-loading');
    var bridgeTimer = setInterval(function () {
      flushBridge();
      if (bridgeReady) clearInterval(bridgeTimer);
    }, 25);
    var loadingObserver = loadingScreen && new MutationObserver(flushBridge);
    if (loadingObserver) loadingObserver.observe(loadingScreen, { attributes: true, attributeFilter: ['class', 'hidden'] });
    window.addEventListener('pagehide', function () {
      postBridge('maker-wasm-loading');
      clearInterval(bridgeTimer);
      if (loadingObserver) loadingObserver.disconnect();
    }, { once: true });
    window.addEventListener('message', function (ev) {
      var data = ev.data;
      if (ev.origin !== location.origin || ev.source !== window.parent ||
          !data || data.protocol !== bridgeProtocol || data.type !== 'maker-wasm-command' ||
          data.sessionId && data.sessionId !== sessionId ||
          !Object.prototype.hasOwnProperty.call(data, 'payload')) return;
      var commandId = typeof data.commandId === 'string' && data.commandId.length <= 120 ? data.commandId : undefined;
      var content;
      try {
        var payload = JSON.stringify(data.payload);
        if (payload === undefined) throw new Error();
        content = '{"seq":' + (++bridgeSeq) + ',"payload":' + payload + '}';
      } catch (_) {
        acknowledgeCommand(commandId, 'WASM 命令必须可序列化为 JSON。');
        return;
      }
      if (bridgePending) {
        acknowledgeCommand(bridgePending.commandId, 'WASM 待投递命令已被更新的命令替换。');
      }
      bridgePending = { content: content, commandId: commandId };
      flushBridge();
    });

    // The official loader binds Module.print to console.log during initialization.
    var origLog = console.log;
    console.log = function () {
      origLog.apply(console, arguments);
      var marker = '__MAKER_WASM_EVENT__:';
      for (var i = 0; i < arguments.length; i++) {
        if (typeof arguments[i] !== 'string') continue;
        var lines = arguments[i].split(/\\r?\\n/);
        for (var j = 0; j < lines.length; j++) {
          var at = lines[j].indexOf(marker);
          if (at < 0) continue;
          try { postBridge('maker-wasm-event', { event: JSON.parse(lines[j].slice(at + marker.length)) }); }
          catch (_) {}
        }
      }
    };
  }

  function rewriteUrl(input) {
    if (typeof input === 'string' && input.indexOf(OFFICIAL_PREFIX) === 0) {
      return LOCAL_PREFIX + input.slice(OFFICIAL_PREFIX.length);
    }
    return input;
  }

  function isTelemetryUrl(input) {
    if (typeof input !== 'string') return false;
    try {
      var url = new URL(input, location.href);
      return url.protocol === 'https:' && url.hostname.endsWith('.log.aliyuncs.com');
    } catch (_) { return false; }
  }

  var origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var requestUrl = typeof input === 'string' ? input : input && (input.url || input.href);
    if (isTelemetryUrl(requestUrl)) return Promise.resolve(new Response(null, { status: 204 }));
    var rewritten = rewriteUrl(requestUrl);
    if (rewritten !== requestUrl) {
      return origFetch(input instanceof Request ? new Request(rewritten, input) : rewritten, init);
    }
    return origFetch(input, init);
  };

  // Intercept XHR as well in case Emscripten data preload uses XHR.
  var origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    var requestUrl = String(url);
    if (isTelemetryUrl(requestUrl)) {
      // Keep the native XHR completion events, with no upload or network request.
      args[0] = 'GET';
      args[1] = 'data:text/plain,';
      args.length = Math.min(args.length, 3);
    } else {
      args[1] = rewriteUrl(requestUrl);
    }
    return origOpen.apply(this, args);
  };

  // Report runtime errors visibly instead of silent blank screens.
  function showBanner(msg) {
    var el = document.getElementById('wasm-error-banner');
    if (!el) return;
    el.textContent = String(msg || 'UrhoX WASM 加载异常');
    el.style.display = 'block';
    postBridge('maker-wasm-error', { error: el.textContent });
  }
  window.addEventListener('error', function (ev) {
    if (ev && ev.message) showBanner(ev.message);
    else if (ev.target && ev.target.tagName === 'SCRIPT') {
      // The official loader injects this optional debugger, which the player CSP blocks.
      if (ev.target.src === ${JSON.stringify(officialBase + 'web/libs/eruda.min.js')}) return;
      showBanner('UrhoX WASM 脚本加载失败。');
    }
  }, true);
  window.addEventListener('unhandledrejection', function (ev) {
    if (ev && ev.reason) showBanner(ev.reason.message || String(ev.reason));
  });

  var pill = document.getElementById('wasm-mode-pill');
  var params = new URLSearchParams(location.search);
  function hasSharedWasmMemory() {
    if (typeof SharedArrayBuffer === 'undefined') return false;
    try {
      new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });
      return true;
    } catch (_) { return false; }
  }
  // The official loader does not fall back to single-threaded WASM inside an iframe.
  if (!params.has('single_thread') && !hasSharedWasmMemory()) {
    params.set('single_thread', 'true');
    var playerUrl = new URL(location.href);
    playerUrl.search = params.toString();
    history.replaceState(history.state, '', playerUrl);
  }
  var hud = document.getElementById('wasm-hud');
  if (hud && params.get('chrome') === '0') hud.hidden = true;
  var isSingle = params.get('single_thread') === 'true';
  if (pill) {
    pill.textContent = isSingle ? 'UrhoX WASM · 单线程' : 'UrhoX WASM · 多线程';
  }

  function sendKey(code, key, keyCode) {
    var canvas = document.getElementById('canvas');
    var target = canvas || window;
    target.focus && target.focus();
    var down = new KeyboardEvent('keydown', { code: code, key: key, keyCode: keyCode, which: keyCode, bubbles: true });
    var up = new KeyboardEvent('keyup', { code: code, key: key, keyCode: keyCode, which: keyCode, bubbles: true });
    window.dispatchEvent(down);
    setTimeout(function () { window.dispatchEvent(up); }, 40);
  }

  var btnReplay = document.getElementById('btn-replay');
  var btnOrbit = document.getElementById('btn-orbit');
  var btnCamera = document.getElementById('btn-camera');
  var btnReload = document.getElementById('btn-reload');
  if (btnReplay) btnReplay.onclick = function () { sendKey('Space', ' ', 32); };
  if (btnOrbit) btnOrbit.onclick = function () { sendKey('KeyM', 'm', 77); };
  if (btnCamera) btnCamera.onclick = function () { sendKey('KeyC', 'c', 67); };
  if (btnReload) btnReload.onclick = function () { location.reload(); };

  if (EFFECTS.length > 1) {
    var bar = document.getElementById('wasm-hud');
    var nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'wasm-btn';
    nextBtn.textContent = '切换效果 (' + EFFECTS.length + ')';
    nextBtn.onclick = function () { sendKey('Tab', 'Tab', 9); };
    bar && bar.insertBefore(nextBtn, btnReload);
  }
})();
</script>
<script type="importmap">${importMap}</script>
<script src="${LOCAL_WASM_CDN_ROUTE_PREFIX}web/src/index.min.js"></script>
</body>
</html>`;
}
