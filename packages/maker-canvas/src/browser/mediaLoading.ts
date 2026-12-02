import type { CanvasNode, Viewport } from '../contracts.js';
import { canvasThumbHashDecode, canvasThumbHashEncode } from '../features/thumbhash.js';

/*
 * Page helpers for drawing cards before their images arrive. Serialized into the page with
 * Function#toString(); no module-level state.
 */

/** Base64 ThumbHash of a decoded image, or undefined when it cannot be read (e.g. tainted). */
export function canvasThumbHashFromImage(image: HTMLImageElement): string | undefined {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!width || !height) return undefined;
  const scale = Math.min(1, 100 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    context.drawImage(image, 0, 0, w, h);
    const bytes = canvasThumbHashEncode(w, h, context.getImageData(0, 0, w, h).data);
    let binary = '';
    for (let index = 0; index < bytes.length; index++) binary += String.fromCharCode(bytes[index]);
    return btoa(binary);
  } catch {
    return undefined;
  }
}

/** PNG data URL of the blurred preview, or undefined for an unreadable hash. */
export function canvasThumbHashDataUrl(hash: string): string | undefined {
  try {
    const binary = atob(hash);
    const bytes: number[] = [];
    for (let index = 0; index < binary.length; index++) bytes.push(binary.charCodeAt(index));
    const image = canvasThumbHashDecode(bytes);
    const canvas = document.createElement('canvas');
    canvas.width = image.w;
    canvas.height = image.h;
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    const pixels = context.createImageData(image.w, image.h);
    pixels.data.set(image.rgba);
    context.putImageData(pixels, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  }
}

/**
 * Load order of a card's media: 0 when the card intersects the visible board, otherwise its
 * distance (in screen pixels) from the board, so nearer cards load first.
 */
export function canvasMediaPriority(
  node: Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>,
  view: Viewport,
  board: { width: number; height: number }
): number {
  const left = view.x + node.x * view.scale;
  const top = view.y + node.y * view.scale;
  const right = left + node.width * view.scale;
  const bottom = top + node.height * view.scale;
  const dx = right < 0 ? -right : left > board.width ? left - board.width : 0;
  const dy = bottom < 0 ? -bottom : top > board.height ? top - board.height : 0;
  return Math.hypot(dx, dy);
}

/** Loading state of image cards; distinct from the missing-file overlay. */
export const CANVAS_MEDIA_LOADING_STYLES = [
  '.card img.media-loading { background-color: rgba(128, 128, 128, 0.16); background-image: linear-gradient(100deg, transparent 30%, rgba(255, 255, 255, 0.14) 50%, transparent 70%), var(--media-thumb, none); background-size: 220% 100%, contain; background-repeat: no-repeat; background-position: 130% 0, center; animation: canvas-media-shimmer 1.4s ease-in-out infinite; }',
  '@keyframes canvas-media-shimmer { from { background-position: 130% 0, center; } to { background-position: -30% 0, center; } }',
  '.card img.media-fade { animation: canvas-media-fade 0.24s ease-out; }',
  '@keyframes canvas-media-fade { from { opacity: 0; } to { opacity: 1; } }',
  '@media (prefers-reduced-motion: reduce) { .card img.media-loading, .card img.media-fade { animation: none; } }',
].join('\n');
