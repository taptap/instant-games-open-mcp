import { mountBoard } from './boardRuntime.js';

Object.defineProperty(window, 'MakerSvgBoardRuntime', {
  value: Object.freeze({ version: 1, mountBoard }),
});
