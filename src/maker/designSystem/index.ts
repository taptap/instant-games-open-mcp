import tokens from './tokens.json';
import { listMakerIconNames } from './icons.js';

export const MAKER_DESIGN_TOKENS = tokens;
export {
  MAKER_UI_ICONS,
  listMakerIconNames,
  renderMakerIcon,
  type MakerIconName,
} from './icons.js';
export { buildDesignSystemCss } from './primitives.js';

export function getDesignSystemManifest() {
  const iconNames = listMakerIconNames();
  return {
    source: 'src/maker/designSystem/',
    docs: 'docs/MAKER_UI_DESIGN_SYSTEM.md',
    style: 'flat-matte',
    themes: Object.keys(tokens.surfaces),
    colorFamilies: Object.keys(tokens.palette),
    iconCount: iconNames.length,
    iconNames,
  };
}
