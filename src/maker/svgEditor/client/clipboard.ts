export interface CanvasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function clipboardOffset(boxes: CanvasBox[], viewport: CanvasBox, crossCanvas: boolean) {
  if (boxes.length === 0) return { x: 0, y: 0 };
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  if (
    !crossCanvas &&
    cx >= viewport.x &&
    cx <= viewport.x + viewport.width &&
    cy >= viewport.y &&
    cy <= viewport.y + viewport.height
  ) {
    return { x: 28, y: 28 };
  }
  return { x: viewport.x + viewport.width / 2 - cx, y: viewport.y + viewport.height / 2 - cy };
}

/**
 * Topologically orders copied artboards so every source artboard is created before
 * any direct or multi-hop assembly that references it (`A -> B -> C` -> `[A, B, C]`).
 */
export function sortNodesByAssemblyDependencies<
  T extends { id: string; assembly?: { parts: ReadonlyArray<{ sourceNodeId: string }> } },
>(nodes: readonly T[]): T[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: T[] = [];

  const visit = (node: T) => {
    if (visited.has(node.id) || visiting.has(node.id)) return;
    visiting.add(node.id);
    for (const part of node.assembly?.parts ?? []) {
      const dep = byId.get(part.sourceNodeId);
      if (dep && dep.id !== node.id) visit(dep);
    }
    visiting.delete(node.id);
    visited.add(node.id);
    ordered.push(node);
  };

  for (const node of nodes) {
    visit(node);
  }
  return ordered;
}
