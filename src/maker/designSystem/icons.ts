/** Inner SVG geometry on a shared 16 × 16 grid. */
export const MAKER_UI_ICONS = {
  play: '<path d="M5 3.5 12 8 5 12.5Z"/>',
  pause: '<path d="M5.5 3.5v9m5-9v9"/>',
  replay: '<path d="M3.2 6A5 5 0 1 1 3.8 11M3 2.7V6h3.3"/>',
  prevKey: '<path d="M3.5 3.5v9M12 4.5 7 8l5 3.5Z"/>',
  prevFrame: '<path d="M4 4v8m7.5-7-4 3 4 3"/>',
  nextFrame: '<path d="M12 4v8M4.5 5l4 3-4 3"/>',
  nextKey: '<path d="M12.5 3.5v9M4 4.5 9 8l-5 3.5Z"/>',
  addKey: '<path d="m6 3 4.5 4.5L6 12l-4.5-4.5Zm6 7v4m-2-2h4"/>',
  loop: '<path d="m11 2.5 2.5 2.5L11 7.5m2.5-2.5H5a2.5 2.5 0 0 0-2.5 2.5M5 13.5 2.5 11 5 8.5M2.5 11H11a2.5 2.5 0 0 0 2.5-2.5"/>',
  ghost:
    '<path d="M3 8a5 5 0 0 1 10 0v4.5l-2.5-1.6L8 12.5l-2.5-1.6L3 12.5ZM6 7.8h.01m3.98 0h.01"/>',
  flag: '<path d="M3.5 13.5v-11c3-2 5.5 2 9 0v6c-3.5 2-6-2-9 0"/>',
  zoomIn: '<circle cx="7" cy="7" r="4.5"/><path d="m10.3 10.3 3 3M7 5v4M5 7h4"/>',
  zoomOut: '<circle cx="7" cy="7" r="4.5"/><path d="m10.3 10.3 3 3M5 7h4"/>',
  maximize: '<path d="M2.5 6V2.5H6m4 0h3.5V6m0 4v3.5H10m-4 0H2.5V10"/>',
  restore:
    '<rect x="2.5" y="6" width="7.5" height="7.5" rx="1.2"/><path d="M6 3.5V3a.5.5 0 0 1 .5-.5H13a.5.5 0 0 1 .5.5v6.5a.5.5 0 0 1-.5.5h-.5"/>',
  chevronDown: '<path d="m4 6 4 4 4-4"/>',
  target:
    '<circle cx="8" cy="8" r="4.5"/><circle cx="8" cy="8" r="1.3"/><path d="M8 1.5v2m0 9v2M1.5 8h2m9 0h2"/>',
  grid: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M8 2.5v11m-5.5-5.5h11"/>',
  move: '<path d="M8 1.8v12.4M1.8 8h12.4M6 3.8l2-2 2 2M6 12.2l2 2 2-2M3.8 6l-2 2 2 2M12.2 6l2 2-2 2"/>',
  eye: '<path d="M1.5 8s2.5-4 6.5-4 6.5 4 6.5 4S12 12 8 12 1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="1.5"/>',
  eyeOff:
    '<path d="m2.5 2.5 11 11M6 4.3A6 6 0 0 1 8 4c4 0 6.5 4 6.5 4a11 11 0 0 1-2 2.2m-3 1.6A6 6 0 0 1 8 12c-4 0-6.5-4-6.5-4a11 11 0 0 1 2-2.2"/>',
  droplet: '<path d="M8 2.1c2.1 2.6 4.2 5 4.2 7.2a4.2 4.2 0 0 1-8.4 0C3.8 7.1 5.9 4.7 8 2.1Z"/>',
  crop: '<path d="M4 1.8V11a1 1 0 0 0 1 1h9.2m-2.2 2.2V5a1 1 0 0 0-1-1H1.8"/>',
  diamond: '<path d="M8 2.5 13.5 8 8 13.5 2.5 8Z"/>',
  check: '<path d="m3.2 8 3 3 6.6-6.6"/>',
  trash:
    '<path d="M2.5 4.5h11m-9.5 0 .55 8.3a1 1 0 0 0 1 .95h4.9a1 1 0 0 0 1-.95l.55-8.3m-6-2h4l.5 2m-5 0 .5-2m1 4.6v4m2.5-4v4"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3 10.5h0a.5.5 0 0 1-.5-.5V4A1.5 1.5 0 0 1 4 2.5h6a.5.5 0 0 1 .5.5"/>',
  close: '<path d="m4 4 8 8m0-8-8 8"/>',
  group:
    '<path d="M2.5 5V3a.5.5 0 0 1 .5-.5h2m6 0h2a.5.5 0 0 1 .5.5v2m0 6v2a.5.5 0 0 1-.5.5h-2m-6 0H3a.5.5 0 0 1-.5-.5v-2"/><rect x="5.5" y="5.5" width="5" height="5" rx=".8"/>',
  frame: '<path d="M5.5 3v10m5-10v10M3 5.5h10M3 10.5h10"/>',
  backpack:
    '<rect x="3.5" y="4.5" width="9" height="9" rx="2"/><path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M6 10h4m-3 0v1.5"/>',
  quest:
    '<rect x="3.5" y="3.5" width="9" height="10" rx="1.5"/><path d="M6.5 3.5V3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v.5m-3.5 4.5 1.25 1.25L10 6.5"/>',
  link: '<path d="m6.2 9.8 3.6-3.6m-4 5.7-1 1a2.1 2.1 0 0 1-3-3l3-3a2.1 2.1 0 0 1 3 0m2.4-2.8 1-1a2.1 2.1 0 0 1 3 3l-3 3a2.1 2.1 0 0 1-3 0"/>',
  rename:
    '<path d="m3 11 6.8-6.8 2 2L5 13l-2.5.5Zm6.8-6.8 1.3-1.3a1 1 0 0 1 1.4 0l.6.6a1 1 0 0 1 0 1.4l-1.3 1.3M8.5 13.5h5"/>',
  sort: '<path d="M5.5 3v10m-2-2 2 2 2-2m3-8v10m-2-8 2-2 2 2"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.3 10.3 3 3"/>',
} as const;

export type MakerIconName = keyof typeof MAKER_UI_ICONS;

export function listMakerIconNames(): MakerIconName[] {
  return Object.keys(MAKER_UI_ICONS) as MakerIconName[];
}

/** Render a decorative icon. Interactive hosts supply their own accessible name. */
export function renderMakerIcon(name: string, size = 16): string {
  if (!Object.prototype.hasOwnProperty.call(MAKER_UI_ICONS, name)) return '';
  const pixels = Number.isFinite(size) && size > 0 ? size : 16;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 16 16"` +
    ' fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"' +
    ` aria-hidden="true" focusable="false">${MAKER_UI_ICONS[name as MakerIconName]}</svg>`
  );
}
