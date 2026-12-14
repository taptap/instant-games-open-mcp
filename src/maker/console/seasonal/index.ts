/**
 * Standalone, extensible seasonal ornament engine for the local TapTap Maker Workbench.
 *
 * Design boundaries:
 * - Lives exclusively in local workbench shell code (`src/maker/console/seasonal/`), never touching
 *   `packages/maker-canvas/`, `src/maker/canvas/page.ts`, canvas documents, or exports.
 * - Active date windows are evaluated against local wall-clock time as half-open intervals
 *   `[startMonth/startDay 00:00:00, endMonth/endDay 00:00:00)`, supporting cross-year windows.
 * - Outside any active holiday window, the runtime exits immediately with zero DOM mounts,
 *   zero event listeners, and zero timers.
 * - Set `MAKER_SEASONAL_OVERLAY_ENABLED = false` to disable all seasonal themes globally.
 */

import { CHRISTMAS_SEASONAL_THEME } from './christmasTheme.js';
import { NEW_YEAR_SEASONAL_THEME } from './newYearTheme.js';
import type { SeasonalDateWindow, SeasonalThemeConfig } from './types.js';

export type {
  SeasonalCornerOrnament,
  SeasonalDateWindow,
  SeasonalFloatingOrnament,
  SeasonalLogoOrnament,
  SeasonalThemeConfig,
} from './types.js';
export {
  CHRISTMAS_ORNAMENT_CDN_URLS,
  CHRISTMAS_ORNAMENT_FALLBACK_URIS,
  CHRISTMAS_SEASONAL_THEME,
  resolveChristmasOrnamentSrc,
} from './christmasTheme.js';
export {
  NEW_YEAR_ORNAMENT_CDN_URLS,
  NEW_YEAR_ORNAMENT_FALLBACK_URIS,
  NEW_YEAR_SEASONAL_THEME,
  resolveNewYearOrnamentSrc,
} from './newYearTheme.js';

export const MAKER_SEASONAL_OVERLAY_ENABLED = true;

/** Ordered registry of seasonal themes; first active window wins. */
export const SEASONAL_THEMES: readonly SeasonalThemeConfig[] = [
  CHRISTMAS_SEASONAL_THEME,
  NEW_YEAR_SEASONAL_THEME,
];

function dayStamp(month: number, day: number): number {
  return month * 100 + day;
}

/**
 * Checks whether `now` falls inside `[startMonth/startDay 00:00, endMonth/endDay 00:00)`
 * in local calendar time. When `window.year` is set, only that start year matches; otherwise
 * the window recurs annually. Handles both same-year and wrap-around cross-year windows.
 */
export function isWithinSeasonalWindow(
  window: SeasonalDateWindow,
  now: Date = new Date()
): boolean {
  const start = dayStamp(window.startMonth, window.startDay);
  const end = dayStamp(window.endMonth, window.endDay);
  if (start === end) return false;
  if (typeof window.year === 'number') {
    const startTs = new Date(
      window.year,
      window.startMonth - 1,
      window.startDay,
      0,
      0,
      0,
      0
    ).getTime();
    const endYear = start > end ? window.year + 1 : window.year;
    const endTs = new Date(endYear, window.endMonth - 1, window.endDay, 0, 0, 0, 0).getTime();
    const ts = now.getTime();
    return ts >= startTs && ts < endTs;
  }
  const cur = dayStamp(now.getMonth() + 1, now.getDate());
  if (start < end) {
    return cur >= start && cur < end;
  }
  return cur >= start || cur < end;
}

export function resolveActiveSeasonalTheme(
  now: Date = new Date(),
  themes: readonly SeasonalThemeConfig[] = SEASONAL_THEMES
): SeasonalThemeConfig | null {
  if (!MAKER_SEASONAL_OVERLAY_ENABLED) return null;
  for (const theme of themes) {
    if (isWithinSeasonalWindow(theme.window, now)) return theme;
  }
  return null;
}

const SEASONAL_STYLES = `
html[data-maker-seasonal="on"] #maker-mark {
  position: relative;
}

.mxs-ornament {
  position: fixed;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
  transition: opacity .18s ease;
}
.mxs-ornament img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, .34));
}
html[data-theme="light"] .mxs-ornament img {
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, .18));
}

.mxs-logo-ornament {
  position: absolute;
  z-index: 6;
  top: var(--mxs-logo-top, -8px);
  right: var(--mxs-logo-right, -8px);
  width: var(--mxs-logo-w, 26px);
  height: var(--mxs-logo-h, 24px);
}
body.sidebar-collapsed .mxs-logo-ornament {
  top: var(--mxs-logo-ctop, -5px);
  right: var(--mxs-logo-cright, -4px);
  width: var(--mxs-logo-cw, 18px);
  height: var(--mxs-logo-ch, 17px);
}
@media (max-width: 720px) {
  body.sidebar-collapsed .mxs-logo-ornament {
    top: var(--mxs-logo-top, -8px);
    right: var(--mxs-logo-right, -8px);
    width: var(--mxs-logo-w, 26px);
    height: var(--mxs-logo-h, 24px);
  }
}

.mxs-corner-ornament {
  right: var(--mxs-corner-right, 16px);
  bottom: 36px;
  width: var(--mxs-corner-w, 84px);
  height: var(--mxs-corner-h, 85px);
  z-index: 18;
  pointer-events: none;
  opacity: 0.96;
  transition: bottom .18s ease, opacity .18s ease;
}
@media (max-width: 860px), (max-height: 520px) {
  .mxs-corner-ornament {
    display: none !important;
  }
}

.mxs-anchor-ornament {
  z-index: 22;
  opacity: 0.95;
  transform-origin: 50% 18%;
}
.mxs-anchor-ornament[hidden] {
  display: none !important;
}

@media (prefers-reduced-motion: reduce) {
  .mxs-ornament, .mxs-corner-ornament {
    transition: none;
  }
}

html:not([data-maker-seasonal="on"]) .mxs-logo-ornament,
html:not([data-maker-seasonal="on"]) .mxs-corner-ornament,
html:not([data-maker-seasonal="on"]) .mxs-anchor-ornament {
  display: none !important;
}

.mxs-context-menu {
  position: fixed;
  z-index: 1200;
  min-width: 148px;
  padding: 5px;
  border-radius: var(--radius-sm, 8px);
  border: 1px solid var(--border, rgba(255,255,255,.12));
  background: var(--surface-solid, #1c1e24);
  color: var(--text, #eceef2);
  box-shadow: 0 12px 30px rgba(0, 0, 0, .34);
  font-size: 12.5px;
}
html[data-theme="light"] .mxs-context-menu {
  background: #ffffff;
  box-shadow: 0 10px 26px rgba(15, 23, 42, .14);
}
.mxs-context-menu[hidden] {
  display: none;
}
.mxs-context-menu button {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 7px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.mxs-context-menu button:hover {
  background: var(--soft, rgba(255,255,255,.07));
}
.mxs-context-menu .mxs-menu-muted {
  color: var(--muted, #9398a4);
}
.mxs-context-menu .mxs-menu-muted:hover {
  color: var(--text, #eceef2);
}

.mxs-toast {
  position: fixed;
  left: 50%;
  bottom: 44px;
  transform: translateX(-50%);
  z-index: 1190;
  padding: 7px 14px;
  border-radius: 999px;
  border: 1px solid var(--border, rgba(255,255,255,.12));
  background: var(--surface-solid, #1c1e24);
  color: var(--text, #eceef2);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .28);
  font-size: 12px;
  pointer-events: none;
  opacity: 0;
  transition: opacity .2s ease;
}
html[data-theme="light"] .mxs-toast {
  background: #ffffff;
  box-shadow: 0 8px 24px rgba(15, 23, 42, .12);
}
.mxs-toast.is-visible {
  opacity: 1;
}

.mxs-settings-row {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border, rgba(255,255,255,.08));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.mxs-settings-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.mxs-settings-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
.mxs-settings-desc {
  font-size: 12px;
  color: var(--muted);
}
.mxs-settings-row select {
  min-width: 150px;
}
`;

function buildSeasonalScript(
  themes: readonly SeasonalThemeConfig[],
  allowPreviewOverride: boolean
): string {
  return `(function () {
  var THEMES = ${JSON.stringify(themes)};
  var ALLOW_PREVIEW_OVERRIDE = ${JSON.stringify(allowPreviewOverride)};

  // Persistent shell button/control anchor spots that remain mounted across all workbench views.
  var ANCHOR_SPOTS = [
    { id: 'projects-btn', zone: 'sidebar-top', selector: '#projects-button', align: 'tr', dx: 6, dy: -8 },
    { id: 'nav-overview', zone: 'sidebar-mid', selector: '#console-sidebar nav button[data-page="overview"]', align: 'mr', dx: -4, dy: -11 },
    { id: 'nav-build', zone: 'sidebar-mid', selector: '#console-sidebar nav button[data-page="build"]', align: 'mr', dx: -4, dy: -11 },
    { id: 'nav-git', zone: 'sidebar-mid', selector: '#console-sidebar nav button[data-page="git"]', align: 'mr', dx: -4, dy: -11 },
    { id: 'nav-canvas', zone: 'sidebar-mid', selector: '#console-sidebar nav button[data-page="canvas"]', align: 'mr', dx: -4, dy: -11 },
    { id: 'nav-other', zone: 'sidebar-mid', selector: '#console-sidebar nav button[data-page="other"]', align: 'mr', dx: -4, dy: -11 },
    { id: 'theme-switch', zone: 'sidebar-bottom', selector: '.theme-segmented', align: 'tl', dx: -6, dy: -11 },
    { id: 'settings-btn', zone: 'sidebar-bottom', selector: '#settings-button', align: 'tr', dx: 6, dy: -10 },
    { id: 'header-shutdown', zone: 'header-right', selector: '#console-shutdown', align: 'tr', dx: 7, dy: -9 },
    { id: 'header-conn', zone: 'header-right', selector: '#connection', align: 'tl', dx: -8, dy: -8 },
    { id: 'footer-fortune', zone: 'footer', selector: '#fortune-toggle', align: 'tr', dx: 8, dy: -11 }
  ];

  var ANCHOR_MAP = {};
  for (var ai = 0; ai < ANCHOR_SPOTS.length; ai++) {
    ANCHOR_MAP[ANCHOR_SPOTS[ai].id] = ANCHOR_SPOTS[ai];
  }

  function isWithinWindow(win, now) {
    var start = win.startMonth * 100 + win.startDay;
    var end = win.endMonth * 100 + win.endDay;
    if (start === end) return false;
    if (typeof win.year === 'number') {
      var startTs = new Date(win.year, win.startMonth - 1, win.startDay, 0, 0, 0, 0).getTime();
      var endYear = start > end ? win.year + 1 : win.year;
      var endTs = new Date(endYear, win.endMonth - 1, win.endDay, 0, 0, 0, 0).getTime();
      var ts = now.getTime();
      return ts >= startTs && ts < endTs;
    }
    var cur = (now.getMonth() + 1) * 100 + now.getDate();
    return start < end ? (cur >= start && cur < end) : (cur >= start || cur < end);
  }

  function findForcedTheme() {
    if (!ALLOW_PREVIEW_OVERRIDE) return null;
    try {
      var id = new URLSearchParams(location.search).get('seasonal');
      if (!id) return null;
      for (var i = 0; i < THEMES.length; i++) {
        if (THEMES[i].id === id) return THEMES[i];
      }
    } catch (_err) {}
    return null;
  }

  function findActiveTheme(now) {
    for (var i = 0; i < THEMES.length; i++) {
      if (isWithinWindow(THEMES[i].window, now)) return THEMES[i];
    }
    return null;
  }

  function msUntilWindowEnd(win, now) {
    var start = win.startMonth * 100 + win.startDay;
    var end = win.endMonth * 100 + win.endDay;
    var endYear;
    if (typeof win.year === 'number') {
      endYear = start > end ? win.year + 1 : win.year;
    } else {
      var year = now.getFullYear();
      var cur = (now.getMonth() + 1) * 100 + now.getDate();
      endYear = start > end && cur >= start ? year + 1 : year;
    }
    var endDate = new Date(endYear, win.endMonth - 1, win.endDay, 0, 0, 0, 0);
    return endDate.getTime() - now.getTime();
  }

  function msUntilNextStart(now) {
    var year = now.getFullYear();
    var nowTs = now.getTime();
    var minDelay = Infinity;
    for (var i = 0; i < THEMES.length; i++) {
      var win = THEMES[i].window;
      var candidate;
      if (typeof win.year === 'number') {
        candidate = new Date(win.year, win.startMonth - 1, win.startDay, 0, 0, 0, 0);
        if (candidate.getTime() <= nowTs) continue;
      } else {
        candidate = new Date(year, win.startMonth - 1, win.startDay, 0, 0, 0, 0);
        if (candidate.getTime() <= nowTs) {
          candidate = new Date(year + 1, win.startMonth - 1, win.startDay, 0, 0, 0, 0);
        }
      }
      var diff = candidate.getTime() - nowTs;
      if (diff > 0 && diff < minDelay) minDelay = diff;
    }
    return minDelay;
  }

  var forcedTheme = findForcedTheme();
  var activeTheme = null;
  var STORAGE_KEY = '';
  var REFRESH_INTERVAL_MS = 20 * 60 * 1000;
  var FLOATING = [];
  var chosenSpots = {};
  var refreshTimer = 0;
  var expiryTimer = 0;
  var waitTimer = 0;
  var retired = true;
  var listenersBound = false;

  function selectTheme(theme) {
    activeTheme = theme;
    STORAGE_KEY = theme.storageKey;
    REFRESH_INTERVAL_MS = theme.refreshIntervalMs || 20 * 60 * 1000;
    FLOATING = theme.ornaments.floating || [];
    chosenSpots = {};
    retired = false;
  }

  function readState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_err) {
      return {};
    }
  }

  function writeState(patch) {
    var next = Object.assign({}, readState(), patch);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (_err) {}
    return next;
  }

  function isHidden() {
    return retired || Boolean(readState().hidden === true);
  }

  function applyVisibility(hidden) {
    document.documentElement.dataset.makerSeasonal = hidden ? 'off' : 'on';
  }

  function setHidden(hidden) {
    writeState({ hidden: Boolean(hidden) });
    applyVisibility(Boolean(hidden));
    syncSettingsControl(Boolean(hidden));
    positionFloatingOrnaments();
  }

  var toastEl = null;
  var toastTimer = 0;
  function showToast(text) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'mxs-toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (toastEl) toastEl.classList.remove('is-visible');
    }, 3600);
  }

  var menuEl = null;
  function closeMenu() {
    if (menuEl) menuEl.hidden = true;
  }

  function openMenu(clientX, clientY) {
    if (retired) return;
    if (!menuEl) {
      menuEl = document.createElement('div');
      menuEl.className = 'mxs-context-menu';
      menuEl.setAttribute('role', 'menu');
      menuEl.setAttribute('aria-label', activeTheme.label + '操作');
      menuEl.hidden = true;
      document.body.appendChild(menuEl);
    }
    menuEl.replaceChildren();

    if (FLOATING.length > 0) {
      var shuffleBtn = document.createElement('button');
      shuffleBtn.type = 'button';
      shuffleBtn.setAttribute('role', 'menuitem');
      shuffleBtn.textContent = '换个位置';
      shuffleBtn.onclick = function () {
        closeMenu();
        pickRandomSpots(true);
        positionFloatingOrnaments();
        scheduleTimedRefresh();
      };
      menuEl.appendChild(shuffleBtn);
    }

    var hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'mxs-menu-muted';
    hideBtn.setAttribute('role', 'menuitem');
    hideBtn.textContent = '隐藏' + activeTheme.label;
    hideBtn.onclick = function () {
      closeMenu();
      setHidden(true);
      showToast('已隐藏' + activeTheme.label + '，可在左下角「设置 → 偏好设置」重新开启');
    };

    menuEl.appendChild(hideBtn);
    menuEl.hidden = false;

    var rect = menuEl.getBoundingClientRect();
    var x = Math.min(clientX, window.innerWidth - rect.width - 10);
    var y = Math.min(clientY, window.innerHeight - rect.height - 10);
    menuEl.style.left = Math.max(8, x) + 'px';
    menuEl.style.top = Math.max(8, y) + 'px';
  }

  function hitTestOrnament(clientX, clientY) {
    if (isHidden()) return null;
    var els = document.querySelectorAll('.mxs-ornament');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.hidden) continue;
      var style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      var rect = el.getBoundingClientRect();
      if (
        rect.width > 0 &&
        rect.height > 0 &&
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        return el;
      }
    }
    return null;
  }

  function createOrnamentImage(src, fallback, alt) {
    var img = document.createElement('img');
    img.alt = alt;
    img.draggable = false;
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    if (src && fallback && src !== fallback) {
      img.style.opacity = '0';
      img.style.transition = 'opacity .22s ease';
      img.onload = function () { img.style.opacity = '1'; };
      img.onerror = function () {
        if (img.src !== fallback) {
          img.src = fallback;
        } else {
          img.style.display = 'none';
        }
      };
    }
    img.src = src || fallback;
    return img;
  }

  function resolveVisibleSpots() {
    var collapsed = document.body.classList.contains('sidebar-collapsed');
    var available = [];
    for (var i = 0; i < ANCHOR_SPOTS.length; i++) {
      var spot = ANCHOR_SPOTS[i];
      if (collapsed && spot.zone.indexOf('sidebar') === 0) continue;
      var el = document.querySelector(spot.selector);
      if (!el) continue;
      var style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      var rect = el.getBoundingClientRect();
      if (rect.width < 16 || rect.height < 16) continue;
      if (rect.bottom < 8 || rect.top > window.innerHeight - 8 || rect.right < 8 || rect.left > window.innerWidth - 8) continue;
      available.push(spot);
    }
    return available;
  }

  function serializeChosen(map) {
    return FLOATING.map(function (item) { return map[item.id] || ''; }).join('|');
  }

  function pickRandomSpots(forceDifferent) {
    var candidates = resolveVisibleSpots();
    if (candidates.length === 0 || FLOATING.length === 0) {
      chosenSpots = {};
      return;
    }

    var prevSig = serializeChosen(chosenSpots);
    var best = {};

    for (var attempt = 0; attempt < 8; attempt++) {
      var pool = candidates.slice();
      for (var i = pool.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = pool[i];
        pool[i] = pool[j];
        pool[j] = tmp;
      }
      var picked = {};
      var usedZones = {};
      var usedIds = {};
      for (var f = 0; f < FLOATING.length; f++) {
        var chosen = null;
        for (var k = 0; k < pool.length; k++) {
          if (!usedIds[pool[k].id] && !usedZones[pool[k].zone]) {
            chosen = pool[k];
            break;
          }
        }
        if (!chosen) {
          for (var m = 0; m < pool.length; m++) {
            if (!usedIds[pool[m].id]) {
              chosen = pool[m];
              break;
            }
          }
        }
        if (chosen) {
          picked[FLOATING[f].id] = chosen.id;
          usedIds[chosen.id] = true;
          usedZones[chosen.zone] = true;
        }
      }
      best = picked;
      if (!forceDifferent || serializeChosen(best) !== prevSig) break;
    }

    chosenSpots = best;
    writeState({
      spots: chosenSpots,
      nextRefreshAt: Date.now() + REFRESH_INTERVAL_MS
    });
  }

  function scheduleTimedRefresh() {
    clearTimeout(refreshTimer);
    if (retired || FLOATING.length === 0) return;
    var saved = readState();
    var now = Date.now();
    var remaining = typeof saved.nextRefreshAt === 'number' ? saved.nextRefreshAt - now : REFRESH_INTERVAL_MS;
    var delay = Math.max(1000, Math.min(REFRESH_INTERVAL_MS, remaining));
    refreshTimer = setTimeout(function () {
      if (retired) return;
      if (!forcedTheme && !isWithinWindow(activeTheme.window, new Date())) {
        retireOverlay();
        return;
      }
      if (!document.hidden && !isHidden()) {
        pickRandomSpots(true);
        positionFloatingOrnaments();
      } else {
        writeState({ nextRefreshAt: Date.now() + REFRESH_INTERVAL_MS });
      }
      scheduleTimedRefresh();
    }, delay);
  }

  function restoreOrPickSpots() {
    if (FLOATING.length === 0) return;
    var saved = readState();
    var now = Date.now();
    var spotsMap = saved.spots && typeof saved.spots === 'object' ? saved.spots : null;
    var validSaved = Boolean(
      spotsMap &&
      typeof saved.nextRefreshAt === 'number' &&
      saved.nextRefreshAt > now
    );
    if (validSaved) {
      for (var i = 0; i < FLOATING.length; i++) {
        var sid = spotsMap[FLOATING[i].id];
        if (typeof sid !== 'string' || !ANCHOR_MAP[sid]) {
          validSaved = false;
          break;
        }
      }
    }
    if (validSaved) {
      chosenSpots = Object.assign({}, spotsMap);
    } else {
      pickRandomSpots(false);
    }
    scheduleTimedRefresh();
  }

  function placeAtSpot(el, spotId) {
    if (!el) return;
    if (!spotId || isHidden()) {
      el.hidden = true;
      return;
    }
    var spot = ANCHOR_MAP[spotId];
    if (!spot) {
      el.hidden = true;
      return;
    }
    if (document.body.classList.contains('sidebar-collapsed') && spot.zone.indexOf('sidebar') === 0) {
      el.hidden = true;
      return;
    }
    var target = document.querySelector(spot.selector);
    if (!target) {
      el.hidden = true;
      return;
    }
    var rect = target.getBoundingClientRect();
    if (rect.width < 16 || rect.height < 16 || rect.bottom < 12 || rect.top > window.innerHeight - 12) {
      el.hidden = true;
      return;
    }
    var w = el.offsetWidth || 24;
    var h = el.offsetHeight || 24;
    var left = rect.right - w + spot.dx;
    var top = rect.top + spot.dy;
    if (spot.align === 'tl') {
      left = rect.left + spot.dx;
      top = rect.top + spot.dy;
    } else if (spot.align === 'mr') {
      left = rect.right - w + spot.dx;
      top = rect.top + rect.height / 2 + spot.dy;
    }
    left = Math.max(4, Math.min(window.innerWidth - w - 4, Math.round(left)));
    top = Math.max(2, Math.min(window.innerHeight - h - 4, Math.round(top)));
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.dataset.anchorSpot = spot.id;
    el.hidden = false;
  }

  function positionFloatingOrnaments() {
    for (var i = 0; i < FLOATING.length; i++) {
      var item = FLOATING[i];
      var el = document.getElementById('mxs-anchor-' + item.id);
      placeAtSpot(el, chosenSpots[item.id]);
    }
  }

  function mountOrnaments() {
    var logoCfg = activeTheme.ornaments.logo;
    var mark = document.getElementById('maker-mark');
    if (logoCfg && mark && !mark.querySelector('.mxs-logo-ornament')) {
      var logoEl = document.createElement('span');
      logoEl.className = 'mxs-ornament mxs-logo-ornament';
      logoEl.setAttribute('aria-hidden', 'true');
      logoEl.style.setProperty('--mxs-logo-w', logoCfg.width + 'px');
      logoEl.style.setProperty('--mxs-logo-h', logoCfg.height + 'px');
      logoEl.style.setProperty('--mxs-logo-top', logoCfg.top + 'px');
      logoEl.style.setProperty('--mxs-logo-right', logoCfg.right + 'px');
      logoEl.style.setProperty('--mxs-logo-cw', logoCfg.collapsedWidth + 'px');
      logoEl.style.setProperty('--mxs-logo-ch', logoCfg.collapsedHeight + 'px');
      logoEl.style.setProperty('--mxs-logo-ctop', logoCfg.collapsedTop + 'px');
      logoEl.style.setProperty('--mxs-logo-cright', logoCfg.collapsedRight + 'px');
      logoEl.appendChild(createOrnamentImage(logoCfg.src, logoCfg.fallback, logoCfg.alt));
      mark.appendChild(logoEl);
    }

    var cornerCfg = activeTheme.ornaments.corner;
    if (cornerCfg && !document.getElementById('mxs-corner-ornament')) {
      var cornerEl = document.createElement('div');
      cornerEl.id = 'mxs-corner-ornament';
      cornerEl.className = 'mxs-ornament mxs-corner-ornament';
      cornerEl.setAttribute('aria-hidden', 'true');
      cornerEl.style.setProperty('--mxs-corner-w', cornerCfg.width + 'px');
      cornerEl.style.setProperty('--mxs-corner-h', cornerCfg.height + 'px');
      cornerEl.style.setProperty('--mxs-corner-right', cornerCfg.right + 'px');
      cornerEl.appendChild(createOrnamentImage(cornerCfg.src, cornerCfg.fallback, cornerCfg.alt));
      document.body.appendChild(cornerEl);
    }

    for (var i = 0; i < FLOATING.length; i++) {
      var item = FLOATING[i];
      var id = 'mxs-anchor-' + item.id;
      if (document.getElementById(id)) continue;
      var el = document.createElement('div');
      el.id = id;
      el.className = 'mxs-ornament mxs-anchor-ornament';
      el.setAttribute('aria-hidden', 'true');
      el.hidden = true;
      el.style.width = item.width + 'px';
      el.style.height = item.height + 'px';
      el.style.transform = 'rotate(' + item.rotateDeg + 'deg)';
      el.appendChild(createOrnamentImage(item.src, item.fallback, item.alt));
      document.body.appendChild(el);
    }
  }

  function updateCornerPosition() {
    var cornerEl = document.getElementById('mxs-corner-ornament');
    if (!cornerEl) return;
    var canvasSection = document.getElementById('canvas-views');
    var uiSection = document.getElementById('ui-editor-view');
    var svgSection = document.getElementById('svg-editor-view');
    var inEditor =
      (canvasSection && !canvasSection.hidden) ||
      (uiSection && !uiSection.hidden) ||
      (svgSection && !svgSection.hidden);

    var footer = document.querySelector('.workspace-shell > footer');
    var footerHeight = footer ? Math.ceil(footer.getBoundingClientRect().height) : 30;
    cornerEl.style.bottom = footerHeight + (inEditor ? 48 : 6) + 'px';
  }

  function syncSettingsControl(hidden) {
    var select = document.getElementById('mxs-seasonal-select');
    var targetVal = hidden ? 'off' : 'on';
    if (select && select.value !== targetVal) {
      select.value = targetVal;
    }
  }

  function injectSettingsRow() {
    if (retired) return;
    var tabBody = document.getElementById('settings-tab-body');
    if (!tabBody) return;
    var prefCard = tabBody.querySelector('section.card, .workbench-settings-card, .card');
    if (!prefCard || prefCard.id === 'ui-vision-settings') return;
    if (document.getElementById('mxs-seasonal-settings-row')) {
      syncSettingsControl(isHidden());
      return;
    }

    var row = document.createElement('div');
    row.id = 'mxs-seasonal-settings-row';
    row.className = 'mxs-settings-row';

    var meta = document.createElement('div');
    meta.className = 'mxs-settings-meta';
    var title = document.createElement('span');
    title.className = 'mxs-settings-title';
    title.textContent = activeTheme.settingsTitle;
    var desc = document.createElement('span');
    desc.className = 'mxs-settings-desc';
    desc.textContent = activeTheme.settingsDesc;
    meta.append(title, desc);

    var select = document.createElement('select');
    select.id = 'mxs-seasonal-select';
    select.setAttribute('aria-label', activeTheme.settingsTitle);
    [
      ['on', '显示'],
      ['off', '隐藏'],
    ].forEach(function (entry) {
      var opt = document.createElement('option');
      opt.value = entry[0];
      opt.textContent = entry[1];
      select.appendChild(opt);
    });
    select.value = isHidden() ? 'off' : 'on';
    select.onchange = function () {
      setHidden(select.value === 'off');
      if (select.value === 'on') {
        restoreOrPickSpots();
        positionFloatingOrnaments();
      }
    };

    row.append(meta, select);
    prefCard.appendChild(row);
  }

  var stageObserver = null;
  function retireOverlay() {
    if (retired) return;
    retired = true;
    activeTheme = null;
    clearTimeout(refreshTimer);
    clearTimeout(expiryTimer);
    clearTimeout(toastTimer);
    closeMenu();
    if (stageObserver) {
      stageObserver.disconnect();
      stageObserver = null;
    }
    applyVisibility(true);
    document.querySelectorAll('.mxs-ornament, #mxs-seasonal-settings-row').forEach(function (node) {
      node.remove();
    });
    if (!forcedTheme) scheduleNextActivation();
  }

  function scheduleExpiryCheck() {
    clearTimeout(expiryTimer);
    if (forcedTheme || !activeTheme) return;
    var remaining = msUntilWindowEnd(activeTheme.window, new Date());
    if (remaining <= 0) {
      retireOverlay();
      return;
    }
    // Cap timer delay to 12 hours to avoid 32-bit setTimeout overflow on long-lived sessions.
    var delay = Math.min(remaining + 50, 12 * 60 * 60 * 1000);
    expiryTimer = setTimeout(scheduleExpiryCheck, delay);
  }

  function scheduleNextActivation() {
    clearTimeout(waitTimer);
    if (forcedTheme || activeTheme) return;
    var found = findActiveTheme(new Date());
    if (found) {
      activateTheme(found);
      return;
    }
    var remaining = msUntilNextStart(new Date());
    if (!isFinite(remaining)) return;
    var delay = Math.min(remaining + 50, 12 * 60 * 60 * 1000);
    waitTimer = setTimeout(scheduleNextActivation, delay);
  }

  var layoutTimer = 0;
  function scheduleLayoutSync() {
    if (retired) return;
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(function () {
      if (retired) return;
      updateCornerPosition();
      injectSettingsRow();
      positionFloatingOrnaments();
    }, 60);
  }

  function bindGlobalListenersOnce() {
    if (listenersBound) return;
    listenersBound = true;

    document.addEventListener('contextmenu', function (event) {
      if (retired) return;
      if (hitTestOrnament(event.clientX, event.clientY)) {
        event.preventDefault();
        event.stopPropagation();
        openMenu(event.clientX, event.clientY);
      } else {
        closeMenu();
      }
    }, true);
    document.addEventListener('click', function (event) {
      if (menuEl && !menuEl.hidden && !menuEl.contains(event.target)) closeMenu();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') closeMenu();
    });
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', function () {
      if (retired) return;
      updateCornerPosition();
      positionFloatingOrnaments();
    });
    window.addEventListener('storage', function (event) {
      if (retired || event.key !== STORAGE_KEY) return;
      var saved = readState();
      applyVisibility(Boolean(saved.hidden === true));
      syncSettingsControl(Boolean(saved.hidden === true));
      if (saved.spots && typeof saved.spots === 'object') {
        chosenSpots = Object.assign({}, saved.spots);
      }
      positionFloatingOrnaments();
    });

    var stageScroll = document.querySelector('.stage-scroll');
    if (stageScroll) {
      stageScroll.addEventListener('scroll', function () {
        if (!retired) positionFloatingOrnaments();
      }, { passive: true });
    }

    var sidebarNav = document.querySelector('#console-sidebar nav');
    if (sidebarNav) {
      sidebarNav.addEventListener('scroll', function () {
        if (!retired) positionFloatingOrnaments();
      }, { passive: true });
    }

    var sidebarToggle = document.getElementById('sidebar-toggle');
    if (sidebarToggle) {
      sidebarToggle.addEventListener('click', function () {
        if (!retired) setTimeout(positionFloatingOrnaments, 230);
      });
    }
  }

  function activateTheme(theme) {
    clearTimeout(waitTimer);
    selectTheme(theme);
    applyVisibility(isHidden());
    mountOrnaments();
    updateCornerPosition();
    injectSettingsRow();
    restoreOrPickSpots();
    positionFloatingOrnaments();
    scheduleExpiryCheck();
    bindGlobalListenersOnce();

    var stageScroll = document.querySelector('.stage-scroll');
    if (stageScroll && typeof MutationObserver !== 'undefined' && !stageObserver) {
      stageObserver = new MutationObserver(function () {
        scheduleLayoutSync();
      });
      stageObserver.observe(stageScroll, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['hidden'],
      });
    }
  }

  function boot() {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (retired) {
        if (!forcedTheme) scheduleNextActivation();
        return;
      }
      if (!forcedTheme && activeTheme && !isWithinWindow(activeTheme.window, new Date())) {
        retireOverlay();
        return;
      }
      if (!isHidden()) {
        var saved = readState();
        if (typeof saved.nextRefreshAt === 'number' && Date.now() >= saved.nextRefreshAt) {
          pickRandomSpots(true);
          positionFloatingOrnaments();
          scheduleTimedRefresh();
        }
      }
    });

    var initial = forcedTheme || findActiveTheme(new Date());
    if (initial) {
      activateTheme(initial);
    } else {
      scheduleNextActivation();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();`;
}

/** Returns the self-contained style + script snippet injected into the local workbench shell. */
export function getConsoleSeasonalOverlayHtml(options?: {
  allowPreviewOverride?: boolean;
}): string {
  if (!MAKER_SEASONAL_OVERLAY_ENABLED || SEASONAL_THEMES.length === 0) return '';
  const allowPreviewOverride =
    options?.allowPreviewOverride ?? process.env.TAPTAP_MAKER_SEASONAL_PREVIEW === '1';
  // Note: console CSP hashes bare <script>...</script> tags verbatim (no attributes on <script>).
  return `<style id="maker-seasonal-style">${SEASONAL_STYLES}</style><script>/* maker-seasonal */${buildSeasonalScript(SEASONAL_THEMES, allowPreviewOverride)}</script>`;
}
