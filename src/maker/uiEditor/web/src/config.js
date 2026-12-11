// config.js
// 用途：编辑器常量与宿主绑定。window.UrhoxHost 由嵌入页（Web）提供；缺省时使用 Maker 控制台路由。
(function (root) {
  'use strict';

  root.UrhoxConfig = {
    DEFAULT_UI: '',
    DEVICES: {
      '720p': { id: '720p', name: '720p', width: 720, height: 1280, dpr: 1, bezel: 22 },
      '1080p': { id: '1080p', name: '1080p', width: 1080, height: 1920, dpr: 1.5, bezel: 28 },
      '2k': { id: '2k', name: '2K', width: 1440, height: 2560, dpr: 2, bezel: 32 },
      '4k': { id: '4k', name: '4K', width: 2160, height: 3840, dpr: 3, bezel: 36 },
      iphone18: {
        id: 'iphone18',
        name: 'iPhone 18 Pro',
        width: 1206,
        height: 2622,
        dpr: 3,
        bezel: 28,
        safeArea: { top: 186, right: 0, bottom: 102, left: 0 },
        landscapeSafeArea: { top: 0, right: 186, bottom: 63, left: 186 },
      },
      ipadpro: {
        id: 'ipadpro',
        name: 'iPad Pro 13 英寸',
        width: 2064,
        height: 2752,
        dpr: 2,
        bezel: 28,
        safeArea: { top: 48, right: 0, bottom: 40, left: 0 },
        landscapeSafeArea: { top: 48, right: 0, bottom: 40, left: 0 },
      },
    },
  };
  var config = root.UrhoxConfig;
  var host = root.UrhoxHost || consoleHost();
  var assetRevision = 0;
  if (typeof host.fileRoot !== 'string' || !host.fileRoot)
    throw new Error('UI 编辑器宿主缺少文件地址。');
  config.API_ROOT = host.apiRoot || '';
  config.FILE_ROOT = host.fileRoot;
  config.DEFAULT_ASSET_ROOT = config.FILE_ROOT + 'assets/';
  Object.defineProperty(config, 'INITIAL_UI', {
    get: function () { return typeof host.initialUi === 'string' ? host.initialUi : ''; },
  });
  // "auto" shares the Web canvas input classifier; "pan" keeps the fixed trackpad mode.
  // Default (local console): the wheel zooms.
  config.WHEEL = host.wheel === 'auto' ? 'auto' : host.wheel === 'pan' ? 'pan' : 'zoom';
  // Automatic external-change sync (visibility/focus + optional host push); Web hosts that
  // drive UrhoxProject.syncFromDisk() exclusively can opt out with autoSync: false.
  config.AUTO_SYNC = host.autoSync !== false;
  // Optional host wording for the AI guide: { prompt, description, steps }.
  config.GUIDANCE = host.guidance && typeof host.guidance === 'object' ? host.guidance : {};
  config.displayPath = function (value) {
    return value && value.startsWith(config.FILE_ROOT)
      ? decodeURIComponent(value.slice(config.FILE_ROOT.length))
      : value;
  };
  config.fileUrl = function (path) {
    return config.FILE_ROOT + String(path).split('/').map(encodeURIComponent).join('/');
  };
  // Asset roots this host serves; other roots are local blobs or absolute URLs.
  config.ownsAssetRoot = function (assetRoot) {
    return typeof assetRoot === 'string' && assetRoot.indexOf(config.FILE_ROOT) === 0;
  };
  config.bumpAssetRevision = function () {
    assetRevision += 1;
    return assetRevision;
  };
  config.assetRevision = function () {
    return assetRevision;
  };
  config.assetUrl = function (assetRoot, relative) {
    var encoded = String(relative).split('/').map(encodeURIComponent).join('/');
    return host.assetUrl
      ? host.assetUrl(assetRoot, encoded, { revision: assetRevision })
      : assetRoot + encoded;
  };
  config.loadManifest = function () {
    return host.manifest();
  };
  /** Reads a document by its file URL from the manifest. */
  config.readText = function (url) {
    return host.readText(url);
  };
  config.draftFor = function (url) {
    return host.draftFor ? host.draftFor(url) : null;
  };
  config.forgetDraft = function (url) {
    if (host.forgetDraft) host.forgetDraft(url);
  };
  config.subscribeExternalChanges = function (listener) {
    if (typeof host.subscribeExternalChanges !== 'function' || typeof listener !== 'function')
      return null;
    try {
      var off = host.subscribeExternalChanges(listener);
      return typeof off === 'function' ? off : function () {};
    } catch (_) {
      return null;
    }
  };
  /** path: decoded project path such as assets/ui/main.ui.json. */
  config.save = function (path, text, expectedText) {
    return host.save(path, text, expectedText);
  };

  function consoleHost() {
    var query = new URLSearchParams(location.search);
    var project = query.get('project') || '';
    if (!/^[a-f0-9]{64}$/.test(project))
      throw new Error('请从制造工作台选择项目后打开 UI 编辑器。');
    var apiRoot = '/api/projects/' + project + '/ui-editor/';
    config.MAKER_PROJECT = project;
    return {
      apiRoot: apiRoot,
      fileRoot: apiRoot + 'files/',
      initialUi: query.get('ui') || '',
      assetUrl: function (assetRoot, encoded, options) {
        var rev = options && options.revision ? 'r' + options.revision : 'original2';
        return assetRoot + encoded + '?v=' + rev;
      },
      manifest: async function () {
        var res = await fetch(apiRoot + 'manifest', { cache: 'no-store' });
        if (!res.ok) throw new Error('读取项目清单失败（HTTP ' + res.status + '）');
        return res.json();
      },
      readText: async function (url) {
        var res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('读取失败（HTTP ' + res.status + '）');
        return res.text();
      },
      readDesignDraft: async function (url) {
        var res = await fetch(url, { cache: 'no-store' });
        return res.ok ? res.json() : null;
      },
      subscribeExternalChanges: function (listener) {
        if (query.has('render')) return null;
        var disposed = false;
        var timer = null;
        var inFlight = false;
        var lastSignature = null;
        var lastAssetsSignature = null;

        function isVisible() {
          if (typeof document !== 'undefined' && document.hidden) return false;
          try {
            if (window.frameElement && window.frameElement.getClientRects) {
              return window.frameElement.getClientRects().length > 0;
            }
          } catch (_) {
            /* ignore cross-origin frame access */
          }
          return true;
        }

        function schedule(delay) {
          if (disposed) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(pollWatch, delay);
        }

        async function pollWatch() {
          timer = null;
          if (disposed) return;
          if (!isVisible()) {
            schedule(2000);
            return;
          }
          if (inFlight) {
            schedule(2000);
            return;
          }
          inFlight = true;
          try {
            var res = await fetch(apiRoot + 'watch', { cache: 'no-store' });
            if (res.ok) {
              var data = await res.json();
              if (data && typeof data.signature === 'string') {
                if (lastSignature !== null && data.signature !== lastSignature) {
                  var assetsChanged =
                    lastAssetsSignature !== null &&
                    typeof data.assetsSignature === 'string' &&
                    data.assetsSignature !== lastAssetsSignature;
                  lastSignature = data.signature;
                  lastAssetsSignature =
                    typeof data.assetsSignature === 'string' ? data.assetsSignature : null;
                  listener({ source: 'watch', assetsChanged: assetsChanged });
                } else {
                  lastSignature = data.signature;
                  lastAssetsSignature =
                    typeof data.assetsSignature === 'string' ? data.assetsSignature : null;
                }
              }
            }
          } catch (_) {
            /* Console may be restarting or temporarily unreachable; retry quietly. */
          } finally {
            inFlight = false;
            if (!disposed) schedule(2000);
          }
        }

        function onResume() {
          if (!disposed && isVisible()) schedule(150);
        }

        document.addEventListener('visibilitychange', onResume);
        window.addEventListener('focus', onResume);
        schedule(1200);
        return function () {
          disposed = true;
          if (timer) clearTimeout(timer);
          document.removeEventListener('visibilitychange', onResume);
          window.removeEventListener('focus', onResume);
        };
      },
      save: async function (path, text, expectedText) {
        var response = await fetch(apiRoot + 'save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: path, content: text, expectedText: expectedText }),
        });
        var result = await response.json();
        if (!response.ok || !result.ok) {
          return {
            ok: false,
            error: result.error || '保存失败，请保留修改后重试。',
            conflict: response.status === 409 && result.code === 'DOCUMENT_CHANGED',
          };
        }
        return { ok: true, mode: 'maker' };
      },
    };
  }
})(window);
