import type { CanvasDocument } from '../contracts.js';

export function cloneDocument(document: CanvasDocument): CanvasDocument {
  return {
    ...document,
    viewport: { ...document.viewport },
    nodes: document.nodes.map((node) => ({
      ...node,
      ...(node.assetVersion ? { assetVersion: { ...node.assetVersion } } : {}),
      ...(node.mark ? { mark: { ...node.mark } } : {}),
      ...(node.referenceInput ? { referenceInput: { ...node.referenceInput } } : {}),
      ...(node.mergeIcons ? { mergeIcons: structuredClone(node.mergeIcons) } : {}),
      ...(node.audioInfo ? { audioInfo: structuredClone(node.audioInfo) } : {}),
      ...(node.voiceInfo ? { voiceInfo: structuredClone(node.voiceInfo) } : {}),
      ...(node.sourceSnapshot ? { sourceSnapshot: { ...node.sourceSnapshot } } : {}),
    })),
    edges: document.edges.map((edge) => ({
      ...edge,
      ...(edge.route ? { route: { ...edge.route } } : {}),
    })),
  };
}
