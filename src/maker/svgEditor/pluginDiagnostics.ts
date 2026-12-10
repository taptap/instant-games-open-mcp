export const SVG_PLUGIN_DIAGNOSTIC = 'maker:diagnostic';
export const SVG_PLUGIN_PERFORMANCE = 'maker:performance';
export const SVG_PLUGIN_PERFORMANCE_CONTROL = 'maker:performance-control';

export function cleanPluginDiagnostic(message: string, launchToken: string): string {
  return (
    message
      .slice(0, 4096)
      .replaceAll(launchToken || '\u0000', '[已脱敏]')
      .replace(/\b(?:Bearer|Basic)\s+[\w~+/.=-]+/gi, '[已脱敏]')
      .replace(
        /(["']?(?:\w*token|\w*secret|api[_-]?key|authorization|password|pat)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s&,;}]+)/gi,
        '$1[已脱敏]'
      )
      .replace(/https?:\/\/[^\s"'<>]+/gi, (raw) => {
        try {
          const url = new URL(raw);
          if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return url.origin;
          return url.origin + url.pathname;
        } catch {
          return '[URL 已省略]';
        }
      })
      // Strip terminal control characters while preserving line breaks in stack traces.
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ')
      .trim()
      .slice(0, 1500)
  );
}

export const svgPluginDiagnosticScript = `<script>
(() => {
  const query = new URLSearchParams(location.search);
  const stageId = query.get('stageId');
  const launchToken = new URLSearchParams(location.hash.slice(1)).get('makerLaunch');
  if (!stageId || !launchToken || query.get('mode') !== 'modal' || parent === window) return;

  let second = 0;
  let count = 0;
  function report(level, ...args) {
    const now = Math.floor(performance.now() / 1000);
    if (now !== second) { second = now; count = 0; }
    if (++count > 40) return;
    const message = args.slice(0, 10).map(value => {
      if (value instanceof Error) return String(value.stack || value.message).slice(0, 1500);
      if (typeof value === 'object' && value !== null) return '[对象]';
      return String(value).slice(0, 1500);
    }).join(' ').slice(0, 4096);
    parent.postMessage({ protocol: 'maker-svg-canvas-v1', type: '${SVG_PLUGIN_DIAGNOSTIC}',
      stageId, launchToken, level, message }, location.origin);
  }

  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      original(...args);
      try { report(method, ...args); } catch {}
    };
  }
  addEventListener('error', event => {
    if (event instanceof ErrorEvent) {
      report('error', event.error || event.message, event.filename, '行 ' + event.lineno + ':' + event.colno);
    } else if (event.target instanceof Element) {
      const source = event.target.getAttribute('src') || event.target.getAttribute('href');
      report('error', '资源加载失败', event.target.localName, source || '');
    }
  }, true);
  addEventListener('unhandledrejection', event => report('error', '未处理的 Promise 拒绝', event.reason));
  addEventListener('securitypolicyviolation', event => {
    report('error', '内容安全策略拦截', event.effectiveDirective, event.blockedURI);
  });

  let monitoring = false;
  let animationFrame = 0;
  let started;
  let previous;
  let intervals = [];
  function tick(now) {
    started ??= now;
    if (previous !== undefined && intervals.length < 360) intervals.push(now - previous);
    previous = now;
    if (now - started >= 900 && intervals.length) {
      intervals.sort((a, b) => a - b);
      const total = intervals.reduce((sum, value) => sum + value, 0);
      if (total > 0) parent.postMessage({
        protocol: 'maker-svg-canvas-v1', type: '${SVG_PLUGIN_PERFORMANCE}', stageId, launchToken,
        fps: 1000 * intervals.length / total,
        p95: intervals[Math.ceil(0.95 * intervals.length) - 1],
        worst: intervals[intervals.length - 1]
      }, location.origin);
      started = now;
      intervals = [];
    }
    animationFrame = requestAnimationFrame(tick);
  }
  function resetSampling() {
    cancelAnimationFrame(animationFrame);
    started = previous = undefined;
    intervals = [];
    if (monitoring && !document.hidden) animationFrame = requestAnimationFrame(tick);
  }
  addEventListener('message', event => {
    const data = event.data;
    if (event.source !== parent || event.origin !== location.origin || data?.stageId !== stageId ||
        data.protocol !== 'maker-svg-canvas-v1' || data.type !== '${SVG_PLUGIN_PERFORMANCE_CONTROL}') return;
    monitoring = data.enabled === true;
    resetSampling();
  });
  document.addEventListener('visibilitychange', resetSampling);
})();
</script>`;
