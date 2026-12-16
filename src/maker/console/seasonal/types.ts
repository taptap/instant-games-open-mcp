/**
 * Declarative contract for local workbench seasonal ornament themes.
 * Add future holidays (e.g. Spring Festival, Mid-Autumn) by registering a new
 * `SeasonalThemeConfig` in `src/maker/console/seasonal/index.ts`.
 */

export interface SeasonalDateWindow {
  /** Optional 4-digit start year (e.g. 2027) for year-specific themes; omit for annual recurrence. */
  year?: number;
  /** 1-based inclusive start month (1-12). */
  startMonth: number;
  /** 1-based inclusive start day of month at 00:00:00 local time. */
  startDay: number;
  /** 1-based exclusive end month (1-12). */
  endMonth: number;
  /** 1-based exclusive end day of month at 00:00:00 local time. */
  endDay: number;
}

export interface SeasonalLogoOrnament {
  src: string;
  fallback: string;
  alt: string;
  width: number;
  height: number;
  top: number;
  right: number;
  collapsedWidth: number;
  collapsedHeight: number;
  collapsedTop: number;
  collapsedRight: number;
}

export interface SeasonalCornerOrnament {
  src: string;
  fallback: string;
  alt: string;
  width: number;
  height: number;
  right: number;
}

export interface SeasonalFloatingOrnament {
  id: string;
  src: string;
  fallback: string;
  alt: string;
  width: number;
  height: number;
  rotateDeg: number;
}

export interface SeasonalThemeConfig {
  id: string;
  label: string;
  settingsTitle: string;
  settingsDesc: string;
  storageKey: string;
  window: SeasonalDateWindow;
  refreshIntervalMs: number;
  ornaments: {
    logo?: SeasonalLogoOrnament;
    corner?: SeasonalCornerOrnament;
    floating: SeasonalFloatingOrnament[];
  };
}
