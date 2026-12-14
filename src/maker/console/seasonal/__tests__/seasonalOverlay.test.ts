import vm from 'node:vm';
import {
  CHRISTMAS_ORNAMENT_FALLBACK_URIS,
  CHRISTMAS_SEASONAL_THEME,
  MAKER_SEASONAL_OVERLAY_ENABLED,
  NEW_YEAR_ORNAMENT_FALLBACK_URIS,
  NEW_YEAR_SEASONAL_THEME,
  SEASONAL_THEMES,
  getConsoleSeasonalOverlayHtml,
  isWithinSeasonalWindow,
  resolveActiveSeasonalTheme,
  resolveChristmasOrnamentSrc,
  resolveNewYearOrnamentSrc,
} from '../index.js';
import { getConsoleHtml } from '../../web.js';
import { CANVAS_PAGE_MARKER, getCanvasPageHtml } from '../../../canvas/page.js';

describe('seasonal workbench overlay', () => {
  it('enforces the Dec 1 00:00 - Dec 26 00:00 local window for Christmas', () => {
    const win = CHRISTMAS_SEASONAL_THEME.window;
    expect(isWithinSeasonalWindow(win, new Date(2026, 10, 30, 23, 59, 59))).toBe(false);
    expect(isWithinSeasonalWindow(win, new Date(2026, 11, 1, 0, 0, 0))).toBe(true);
    expect(isWithinSeasonalWindow(win, new Date(2026, 11, 14, 20, 30, 0))).toBe(true);
    expect(isWithinSeasonalWindow(win, new Date(2026, 11, 25, 23, 59, 59))).toBe(true);
    expect(isWithinSeasonalWindow(win, new Date(2026, 11, 26, 0, 0, 0))).toBe(false);
    expect(isWithinSeasonalWindow(win, new Date(2026, 11, 26, 12, 0, 0))).toBe(false);

    expect(resolveActiveSeasonalTheme(new Date(2026, 11, 14))?.id).toBe('christmas');
    expect(resolveActiveSeasonalTheme(new Date(2026, 11, 26, 0, 0, 0))).toBeNull();
  });

  it('enforces the Jan 1 00:00 - Jan 3 23:59 (retires Jan 4 00:00) window exclusively for 2027', () => {
    const win = NEW_YEAR_SEASONAL_THEME.window;
    expect(win.year).toBe(2027);
    expect(isWithinSeasonalWindow(win, new Date(2026, 0, 2, 12, 0, 0))).toBe(false);
    expect(isWithinSeasonalWindow(win, new Date(2026, 11, 31, 23, 59, 59))).toBe(false);
    expect(isWithinSeasonalWindow(win, new Date(2027, 0, 1, 0, 0, 0))).toBe(true);
    expect(isWithinSeasonalWindow(win, new Date(2027, 0, 2, 12, 0, 0))).toBe(true);
    expect(isWithinSeasonalWindow(win, new Date(2027, 0, 3, 23, 59, 59))).toBe(true);
    expect(isWithinSeasonalWindow(win, new Date(2027, 0, 4, 0, 0, 0))).toBe(false);
    // Must not re-trigger the "2027" ornament in 2028
    expect(isWithinSeasonalWindow(win, new Date(2028, 0, 1, 0, 0, 0))).toBe(false);
    expect(isWithinSeasonalWindow(win, new Date(2028, 0, 2, 12, 0, 0))).toBe(false);

    expect(resolveActiveSeasonalTheme(new Date(2026, 11, 31, 23, 59, 59))).toBeNull();
    expect(resolveActiveSeasonalTheme(new Date(2027, 0, 1, 0, 0, 0))?.id).toBe('new-year');
    expect(resolveActiveSeasonalTheme(new Date(2027, 0, 3, 23, 59, 59))?.id).toBe('new-year');
    expect(resolveActiveSeasonalTheme(new Date(2027, 0, 4, 0, 0, 0))).toBeNull();
    expect(resolveActiveSeasonalTheme(new Date(2028, 0, 2, 12, 0, 0))).toBeNull();
  });

  it('supports wrap-around cross-year holiday windows for future seasonal themes', () => {
    const newYearWindow = { startMonth: 12, startDay: 28, endMonth: 1, endDay: 4 };
    expect(isWithinSeasonalWindow(newYearWindow, new Date(2026, 11, 27, 23, 59, 59))).toBe(false);
    expect(isWithinSeasonalWindow(newYearWindow, new Date(2026, 11, 28, 0, 0, 0))).toBe(true);
    expect(isWithinSeasonalWindow(newYearWindow, new Date(2027, 0, 3, 23, 59, 59))).toBe(true);
    expect(isWithinSeasonalWindow(newYearWindow, new Date(2027, 0, 4, 0, 0, 0))).toBe(false);
  });

  it('embeds CSP-hashable seasonal runtime with Christmas & New Year assets, click-through ornaments, and no snow', () => {
    expect(MAKER_SEASONAL_OVERLAY_ENABLED).toBe(true);
    expect(SEASONAL_THEMES.map((t) => t.id)).toEqual(['christmas', 'new-year']);

    for (const key of ['hat', 'tree', 'bell', 'stocking'] as const) {
      expect(resolveChristmasOrnamentSrc(key)).toBe(CHRISTMAS_ORNAMENT_FALLBACK_URIS[key]);
      expect(CHRISTMAS_ORNAMENT_FALLBACK_URIS[key]).toMatch(/^data:image\/webp;base64,/);
    }
    for (const key of ['crown', 'trophy2027', 'star', 'popper'] as const) {
      expect(resolveNewYearOrnamentSrc(key)).toBe(NEW_YEAR_ORNAMENT_FALLBACK_URIS[key]);
      expect(NEW_YEAR_ORNAMENT_FALLBACK_URIS[key]).toMatch(/^data:image\/webp;base64,/);
    }

    const snippet = getConsoleSeasonalOverlayHtml();
    expect(snippet).toContain('maker-seasonal-style');
    expect(snippet).toContain('<script>/* maker-seasonal */');
    expect(snippet).toContain('pointer-events: none;');
    expect(snippet).not.toContain('pointer-events: auto');
    expect(snippet).toContain('var ALLOW_PREVIEW_OVERRIDE = false;');
    expect(snippet).toContain('hitTestOrnament');
    expect(snippet).toContain('msUntilWindowEnd');
    expect(snippet).toContain('换个位置');
    expect(snippet).toContain('元旦装饰');
    expect(snippet).toContain('#console-sidebar nav');
    expect(snippet).not.toContain('requestAnimationFrame');
    expect(snippet).not.toContain('data-maker-seasonal-snow');

    const consoleHtml = getConsoleHtml();
    const bareScripts = [...consoleHtml.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
    expect(bareScripts.length).toBe(2);
    expect(bareScripts[1][1]).toContain('/* maker-seasonal */');
  });

  it('keeps local and shared canvas page HTML completely untouched', () => {
    const canvasHtml = getCanvasPageHtml();
    expect(canvasHtml).toContain(CANVAS_PAGE_MARKER);
    expect(canvasHtml).not.toContain('maker-seasonal');
  });

  it('auto-triggers Christmas and New Year 2027 in the actual inline script across clock boundaries without URL overrides', () => {
    const snippet = getConsoleSeasonalOverlayHtml();
    const match = snippet.match(/<script>([\s\S]*?)<\/script>/i);
    expect(match).toBeTruthy();
    const scriptCode = match![1];

    function runAt(initialDate: Date, search = '') {
      let currentTime = initialDate.getTime();
      const scheduled = new Map<number, { fn: () => void; at: number }>();
      let nextTimerId = 1;
      const mountedAlts = new Set<string>();
      const store = new Map<string, string>();

      function makeEl(tag: string) {
        const children: ReturnType<typeof makeEl>[] = [];
        const el: Record<string, unknown> = {
          tagName: tag.toUpperCase(),
          id: '',
          className: '',
          alt: '',
          src: '',
          hidden: false,
          dataset: {} as Record<string, string>,
          style: {
            setProperty: () => {},
          } as Record<string, unknown>,
          children,
          setAttribute: () => {},
          addEventListener: () => {},
          getBoundingClientRect: () => ({
            left: 10,
            top: 10,
            right: 80,
            bottom: 40,
            width: 70,
            height: 30,
          }),
          querySelector: () => null,
          appendChild: (child: Record<string, unknown>) => {
            children.push(child as ReturnType<typeof makeEl>);
            if (child.tagName === 'IMG' && typeof child.alt === 'string') {
              mountedAlts.add(child.alt);
            }
            return child;
          },
          append: (...nodes: Record<string, unknown>[]) => {
            nodes.forEach((n) => (el.appendChild as (c: Record<string, unknown>) => void)(n));
          },
          replaceChildren: () => {
            children.length = 0;
          },
          remove: () => {
            for (const c of children) {
              if (c.tagName === 'IMG' && typeof c.alt === 'string') {
                mountedAlts.delete(c.alt);
              }
            }
          },
        };
        return el;
      }

      const mark = makeEl('button');
      mark.id = 'maker-mark';
      const body = makeEl('body');
      body.classList = { contains: () => false };
      const docEl = makeEl('html');
      const byId: Record<string, ReturnType<typeof makeEl>> = { 'maker-mark': mark };
      const allOrnaments: ReturnType<typeof makeEl>[] = [];

      const origAppendBody = body.appendChild as (c: Record<string, unknown>) => void;
      body.appendChild = (child: Record<string, unknown>) => {
        if (typeof child.id === 'string' && child.id) {
          byId[child.id] = child as ReturnType<typeof makeEl>;
        }
        if (String(child.className || '').includes('mxs-ornament')) {
          allOrnaments.push(child as ReturnType<typeof makeEl>);
        }
        return origAppendBody(child);
      };
      const origAppendMark = mark.appendChild as (c: Record<string, unknown>) => void;
      mark.appendChild = (child: Record<string, unknown>) => {
        if (String(child.className || '').includes('mxs-ornament')) {
          allOrnaments.push(child as ReturnType<typeof makeEl>);
        }
        return origAppendMark(child);
      };

      const RealDate = Date;
      class FakeDate extends RealDate {
        constructor(...args: unknown[]) {
          if (args.length === 0) {
            super(currentTime);
          } else {
            super(...(args as [number, number, number, number, number, number, number]));
          }
        }
        static override now(): number {
          return currentTime;
        }
      }

      const sandbox: Record<string, unknown> = {
        Date: FakeDate,
        Math,
        Object,
        Array,
        String,
        Boolean,
        Number,
        JSON,
        URLSearchParams,
        isFinite,
        location: { search },
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
        },
        getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
        setTimeout: (fn: () => void, ms = 0) => {
          const id = nextTimerId++;
          scheduled.set(id, { fn, at: currentTime + ms });
          return id;
        },
        clearTimeout: (id: number) => {
          scheduled.delete(id);
        },
        window: {
          innerWidth: 1440,
          innerHeight: 900,
          addEventListener: () => {},
        },
        document: {
          readyState: 'complete',
          hidden: false,
          documentElement: docEl,
          body,
          createElement: (tag: string) => makeEl(tag),
          getElementById: (id: string) => byId[id] || null,
          querySelector: (sel: string) => (sel === '#projects-button' ? makeEl('button') : null),
          querySelectorAll: (sel: string) => {
            if (sel.includes('.mxs-ornament')) return [...allOrnaments];
            return [];
          },
          addEventListener: () => {},
        },
      };

      vm.runInNewContext(scriptCode, sandbox);

      return {
        alts: () => [...mountedAlts].sort(),
        seasonalAttr: () => (docEl.dataset as Record<string, string>).makerSeasonal,
        advanceTo: (nextDate: Date) => {
          currentTime = nextDate.getTime();
          for (let guard = 0; guard < 12; guard++) {
            const due = [...scheduled.entries()]
              .filter(([, task]) => task.at <= currentTime)
              .sort((a, b) => a[1].at - b[1].at);
            if (due.length === 0) break;
            const [id, task] = due[0];
            scheduled.delete(id);
            task.fn();
          }
        },
      };
    }

    // 1. Before Christmas -> idle, then crosses midnight into Dec 1 -> auto-mounts Christmas!
    const preXmas = runAt(new Date(2026, 10, 30, 23, 59, 58));
    expect(preXmas.alts()).toEqual([]);
    preXmas.advanceTo(new Date(2026, 11, 1, 0, 0, 1));
    expect(preXmas.alts()).toEqual(['圣诞帽', '圣诞树', '圣诞袜', '圣诞铃铛']);
    expect(preXmas.seasonalAttr()).toBe('on');

    // 2. End of Christmas -> crosses midnight into Dec 26 -> auto-retires!
    const endXmas = runAt(new Date(2026, 11, 25, 23, 59, 58));
    expect(endXmas.alts()).toEqual(['圣诞帽', '圣诞树', '圣诞袜', '圣诞铃铛']);
    endXmas.advanceTo(new Date(2026, 11, 26, 0, 0, 1));
    expect(endXmas.alts()).toEqual([]);
    expect(endXmas.seasonalAttr()).toBe('off');

    // 3. Before New Year -> idle, crosses midnight into Jan 1 2027 -> auto-mounts New Year 2027!
    const preNy = runAt(new Date(2026, 11, 31, 23, 59, 58));
    expect(preNy.alts()).toEqual([]);
    preNy.advanceTo(new Date(2027, 0, 1, 0, 0, 1));
    expect(preNy.alts()).toEqual(['2027 新年摆件', '新年小皇冠', '金色星芒', '青金小礼炮']);
    expect(preNy.seasonalAttr()).toBe('on');

    // 4. End of Jan 3 -> crosses midnight into Jan 4 -> auto-retires!
    const endNy = runAt(new Date(2027, 0, 3, 23, 59, 58));
    expect(endNy.alts()).toEqual(['2027 新年摆件', '新年小皇冠', '金色星芒', '青金小礼炮']);
    endNy.advanceTo(new Date(2027, 0, 4, 0, 0, 1));
    expect(endNy.alts()).toEqual([]);
    expect(endNy.seasonalAttr()).toBe('off');

    // 5. In 2028 Jan 1-3 -> "2027" theme must NOT activate again!
    const ny2028 = runAt(new Date(2028, 0, 2, 12, 0, 0));
    expect(ny2028.alts()).toEqual([]);

    // 6. Default production snippet ignores ?seasonal=new-year outside window
    const bypassAttempt = runAt(new Date(2026, 6, 1, 12, 0, 0), '?seasonal=new-year');
    expect(bypassAttempt.alts()).toEqual([]);
  });
});
