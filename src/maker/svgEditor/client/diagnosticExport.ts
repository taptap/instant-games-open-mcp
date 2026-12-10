import { cleanPluginDiagnostic } from '../pluginDiagnostics.js';

interface BrowserIdentity {
  userAgent: string;
  platform?: string;
  userAgentData?: {
    brands: ReadonlyArray<{ brand: string; version: string }>;
    platform: string;
  };
}

export function describeDiagnosticBrowser(browser: BrowserIdentity) {
  const userAgent = browser.userAgent;
  const brands = (browser.userAgentData?.brands ?? []).filter(
    ({ brand }) => !/^not\W*a\W*brand$/i.test(brand)
  );
  const signature = [
    ['Cindy', /\bCindy\/([\d.]+)/i],
    ['Electron', /\bElectron\/([\d.]+)/],
    ['Edge', /\bEdg(?:A|iOS)?\/([\d.]+)/],
    ['Opera', /\b(?:OPR|OPiOS)\/([\d.]+)/],
    ['Samsung Internet', /\bSamsungBrowser\/([\d.]+)/],
    ['Firefox', /\b(?:Firefox|FxiOS)\/([\d.]+)/],
    ['Chrome Headless', /\bHeadlessChrome\/([\d.]+)/],
    ['Safari', /\bVersion\/([\d.]+).*\bSafari\//],
  ] as const;
  const brand = brands.find(({ brand }) => brand !== 'Chromium') ?? brands[0];
  const chromium = userAgent.match(/\b(Chromium|Chrome|CriOS)\/([\d.]+)/);
  const metadata = {
    platform: browser.userAgentData?.platform || browser.platform || null,
    brands,
    userAgent: cleanPluginDiagnostic(userAgent, ''),
  };
  for (const [name, pattern] of signature) {
    const version = userAgent.match(pattern)?.[1];
    if (version) return { name, version, ...metadata };
  }
  if (brand) return { name: brand.brand, version: brand.version, ...metadata };
  if (chromium) {
    return {
      name: chromium[1] === 'Chromium' ? 'Chromium' : 'Chrome',
      version: chromium[2],
      ...metadata,
    };
  }
  return { name: '未知浏览器', version: null, ...metadata };
}

export function getDiagnosticPageState() {
  return { visibility: document.visibilityState, focused: document.hasFocus() };
}

let pageId: string | undefined;

/** Save a local snapshot with only the editor origin and the explicitly supplied diagnostics. */
export function downloadCanvasDiagnostics(
  kind: 'performance' | 'stage-log',
  canvas: { id: string; title: string } | null,
  data: object
) {
  pageId ??= crypto.randomUUID();
  const browser = describeDiagnosticBrowser(navigator);
  const exportedAt = new Date().toISOString();
  const report = {
    schemaVersion: 1,
    kind,
    exportedAt,
    browser,
    page: {
      id: pageId,
      origin: location.origin,
      openedAt: new Date(performance.timeOrigin).toISOString(),
      ...getDiagnosticPageState(),
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        dpr: window.devicePixelRatio,
      },
    },
    canvas: canvas && { id: canvas.id, title: cleanPluginDiagnostic(canvas.title, '') },
    data,
  };
  const browserName = browser.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const timestamp = exportedAt.replace(/[:.]/g, '-');
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `maker-${kind}-${browserName || 'browser'}-${timestamp}-${pageId.slice(0, 8)}.json`;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
