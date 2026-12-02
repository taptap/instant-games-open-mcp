import type { CanvasModelQuality, CanvasModelAttempt } from '../contracts.js';
export type { CanvasModelQuality, CanvasModelAttempt } from '../contracts.js';
import type { CanvasDocument, CanvasNode } from '../contracts.js';
import { canvasNodeVersion } from '../core/dependencies.js';

export function canvasModelInput(document: CanvasDocument, id: string) {
  const target = document.nodes.find((node) => node.id === id);
  const source = (node: CanvasNode, kind: string, type: string) => {
    const edges = document.edges.filter((edge) => edge.to === node.id && edge.kind === kind);
    const result = edges.length === 1 && document.nodes.find((node) => node.id === edges[0].from);
    if (!result || result.type !== type)
      throw new Error('模型卡片缺少唯一且匹配的上游，请使用基础模型模板。');
    return result;
  };
  if (!target || !['model', 'model-views'].includes(target.type))
    throw new Error('请选择多视图或模型卡片。');
  const views = target.type === 'model' ? source(target, 'views-model', 'model-views') : target;
  const character = source(views, 'character-views', 'image');
  return {
    target,
    views,
    character,
    quality: views.modelQuality || ('balanced' as CanvasModelQuality),
  };
}

export function canvasModelIsCurrent(
  document: CanvasDocument,
  attempt: CanvasModelAttempt
): boolean {
  try {
    const input = canvasModelInput(document, attempt.nodeId);
    return (
      input.character.id === attempt.sourceId &&
      canvasNodeVersion(input.character) === attempt.sourceVersion &&
      !input.character.templatePending &&
      input.quality === attempt.quality
    );
  } catch {
    return false;
  }
}

export function canvasModelGroup(document: CanvasDocument, sectionId?: string): boolean {
  return Boolean(
    sectionId &&
      document.nodes.some(
        (node) =>
          node.sectionId === sectionId && (node.type === 'model' || node.type === 'model-views')
      )
  );
}

/** Multi-view card after a character image, or a model card after a multi-view card. */
export function canvasAppendModelNode(
  document: CanvasDocument,
  type: 'model' | 'model-views',
  sourceId: string,
  createId: () => string
) {
  const source = document.nodes.find((node) => node.id === sourceId);
  if (!source || source.type !== (type === 'model' ? 'model-views' : 'image'))
    throw new Error('多视图需要角色图片，模型需要多视图卡片。');
  const node: CanvasNode = {
    id: createId(),
    type,
    title: type === 'model' ? '3D 模型' : '多视图确认',
    x: source.x + source.width + 80,
    y: source.y + (source.height - 360) / 2,
    width: type === 'model' ? 300 : 480,
    height: 360,
    ...(source.sectionId ? { sectionId: source.sectionId } : {}),
    ...(type === 'model-views' ? { modelQuality: 'balanced' as const } : {}),
  };
  document.nodes.push(node);
  document.edges.push({
    id: createId(),
    from: source.id,
    to: node.id,
    kind: type === 'model' ? 'views-model' : 'character-views',
  });
  return node;
}
