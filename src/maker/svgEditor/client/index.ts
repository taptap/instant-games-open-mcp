import { mountSvgCanvas } from './editor.js';

const host = window as Window & {
  __makerSvgMarkdown?: (tokens: unknown[]) => DocumentFragment;
};
if (host.__makerSvgMarkdown) {
  const renderMarkdown = host.__makerSvgMarkdown;
  delete host.__makerSvgMarkdown;
  mountSvgCanvas(renderMarkdown);
}
