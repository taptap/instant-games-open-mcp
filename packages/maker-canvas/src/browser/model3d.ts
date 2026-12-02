import type { CanvasDocument } from '../contracts.js';
import { canvasAppendModelNode } from '../features/model3d.js';

export function appendCanvasModelNode(
  document: CanvasDocument,
  type: 'model' | 'model-views',
  sourceId: string
) {
  return canvasAppendModelNode(document, type, sourceId, () => crypto.randomUUID());
}
