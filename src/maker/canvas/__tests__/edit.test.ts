import {
  nodesInMarquee,
  removeNodes,
  redoHistory,
  saveAcknowledgement,
  undoHistory,
} from '../edit.js';
import { emptyDocument } from '../model.js';
import { getCanvasPageHtml } from '../page.js';
import { selectionDeletionIds } from '../../../../packages/maker-canvas/src/core/edit.js';

import {
  canvasDuplicateNodes,
  canvasGroupNodes,
} from '../../../../packages/maker-canvas/src/features/documentCommands.js';
import { createCanvasTemplateModel } from '../../../../packages/maker-canvas/src/browser/templates.js';

describe('deleteSelected section membership', () => {
  const card = { x: 10, y: 20, width: 100, height: 80, title: 'card' };
  const source = {
    ...card,
    id: 'source',
    type: 'image' as const,
    sectionId: 'ui',
    assetPath: 'assets/image/design.png',
  };

  test('deletes both UI result notes and incident edges, leaving the original detached', () => {
    const doc = emptyDocument();
    doc.nodes = [
      source,
      {
        ...card,
        id: 'ui',
        type: 'section',
        uiSplit: { name: 'hero', sourcePath: source.assetPath, dismissed: [] },
      },
      { ...card, id: 'split', type: 'note', sectionId: 'ui', uiSplitRole: 'split' },
      { ...card, id: 'composed', type: 'note', sectionId: 'ui', uiSplitRole: 'composed' },
      { ...source, id: 'mirror', mirror: { source: 'ui-split', name: 'hero', key: 'copy' } },
      { ...card, id: 'outside', type: 'image' },
    ];
    doc.edges = [
      { id: 'a', from: 'source', to: 'split', kind: 'image-variant' },
      { id: 'b', from: 'split', to: 'composed', kind: 'image-variant' },
      { id: 'c', from: 'source', to: 'outside', kind: 'image-variant' },
    ];
    expect(selectionDeletionIds(doc, new Set(['ui', 'source']))).toContain('source');
    const selection = new Set(['ui']);
    const after = removeNodes(doc, [...selectionDeletionIds(doc, selection)]);
    expect(after.nodes.map((n) => n.id)).toEqual(['source', 'outside']);
    expect(after.nodes[0].sectionId).toBeUndefined();
    expect(after.edges).toEqual([doc.edges[2]]);
    expect(selection).toEqual(new Set(['ui']));
    expect(source.sectionId).toBe('ui');
    expect(removeNodes(doc, ['ui']).nodes).toHaveLength(5);
  });

  test('keyboard deletion detaches ordinary cards and preserves their wires, unlike explicit group deletion', () => {
    const doc = emptyDocument();
    doc.nodes = [
      { ...card, id: 'plain', type: 'section' },
      { ...source, sectionId: 'plain' },
      { ...source, id: 'other', sectionId: 'plain' },
      {
        ...card,
        type: 'section',
        id: 'ui',
        uiSplit: { name: 'hero', sourcePath: source.assetPath, dismissed: [] },
      },
      { ...card, type: 'note', id: 'user', sectionId: 'ui' },
      { ...card, type: 'note', id: 'split', sectionId: 'ui', uiSplitRole: 'split' },
    ];
    doc.edges = [{ id: 'link', from: 'source', to: 'other', kind: 'image-variant' }];
    const selected = new Set(['plain', 'ui']);
    const after = removeNodes(doc, [...selectionDeletionIds(doc, selected)]);
    expect(after.nodes.map((n) => n.id)).toEqual(['source', 'other', 'user']);
    expect(after.nodes.every((n) => !n.sectionId)).toBe(true);
    expect(after.edges).toEqual(doc.edges);
    expect(removeNodes(doc, [...selectionDeletionIds(doc, selected, true)]).nodes).toEqual([]);
  });

  test.each(['split', 'composed'] as const)(
    'protects %s from duplication and membership changes',
    (uiSplitRole) => {
      const doc = emptyDocument();
      doc.nodes = [
        { ...card, type: 'section', id: 'other' },
        { ...card, type: 'note', id: 'result', sectionId: 'ui', uiSplitRole },
      ];
      const beforeChange = jest.fn();
      const options = { createId: () => 'copy', beforeChange };
      expect(canvasDuplicateNodes(doc, ['result'], options).error).toContain('切分结果');
      expect(canvasGroupNodes(doc, ['result'], options).error).toContain('切分结果');
      expect(canvasGroupNodes(doc, ['result', 'other'], options).error).toContain('切分结果');
      createCanvasTemplateModel().updateMembership(doc, ['result']);
      expect(doc.nodes[1].sectionId).toBe('ui');
      expect(beforeChange).not.toHaveBeenCalled();
    }
  );

  test('expands mixed selections and preserves the sprite source even in a marquee', () => {
    const doc = emptyDocument();
    doc.nodes = [
      {
        ...card,
        id: 'sprite',
        type: 'section',
        spriteGen: {
          name: 'bird',
          type: 'generic',
          sourceId: 'source',
          startedAt: 1,
          dismissed: [],
        },
      },
      { ...source, sectionId: 'sprite' },
      {
        ...card,
        id: 'output',
        type: 'image',
        sectionId: 'sprite',
        mirror: { source: 'sprite-gen', name: 'bird', key: 'ready' },
      },
      { ...card, id: 'group', type: 'section' },
      { ...card, id: 'bundle', type: 'resource-bundle', sectionId: 'group' },
      { ...card, id: 'note', type: 'note' },
    ];
    const ids = selectionDeletionIds(doc, new Set(['sprite', 'source', 'group', 'note']));
    expect(removeNodes(doc, [...ids]).nodes.map((n) => n.id)).toEqual(['source', 'bundle']);
    expect(selectionDeletionIds(doc, new Set(['source']))).toEqual(new Set(['source']));
  });
});

describe('canvas edit acknowledgements', () => {
  test('does not mark later edits saved and ignores another canvas', () => {
    const pending = saveAcknowledgement({
      currentId: 'a',
      currentLayout: 'newer',
      submittedId: 'a',
      submittedLayout: 'older',
      savedRevision: 2,
    });
    expect(pending).toEqual({ apply: true, revision: 2, savedKey: 'older', pending: true });
    expect(
      saveAcknowledgement({
        currentId: 'b',
        currentLayout: 'other',
        submittedId: 'a',
        submittedLayout: 'older',
        savedRevision: 2,
      })
    ).toEqual({ apply: false });
  });

  test('selects every card intersecting the marquee', () => {
    const ids = nodesInMarquee(
      [
        { id: 'in', x: 10, y: 10, width: 40, height: 40 },
        { id: 'out', x: 400, y: 400, width: 20, height: 20 },
      ],
      { x: 0, y: 0, scale: 1 },
      { x1: 0, y1: 0, x2: 30, y2: 30 }
    );
    expect(ids).toEqual(['in']);
  });

  test('removes selected nodes and their edges without mutating the saved asset reference', () => {
    const document = emptyDocument();
    const image = {
      id: 'image',
      type: 'image' as const,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      title: 'image',
      assetPath: 'assets/image/canvas-00000000-0000-4000-8000-000000000000.png',
    };
    const video = {
      id: 'video',
      type: 'video' as const,
      x: 200,
      y: 0,
      width: 100,
      height: 100,
      title: 'video',
    };
    document.nodes = [image, video];
    document.edges = [{ id: 'edge', from: image.id, to: video.id, kind: 'first-frame' }];
    const removed = removeNodes(document, [image.id]);
    expect(removed.nodes.map((node) => node.id)).toEqual([video.id]);
    expect(removed.edges).toEqual([]);
    expect(document.nodes).toHaveLength(2);
    expect(image.assetPath).toBe('assets/image/canvas-00000000-0000-4000-8000-000000000000.png');
  });

  test('undo and redo retain the current viewport', () => {
    const before = emptyDocument();
    const after = { ...before, title: 'edited', viewport: { x: 1, y: 2, scale: 2 } };
    const current = { ...after, viewport: { x: 50, y: 60, scale: 1.5 } };
    expect(undoHistory({ past: [before], future: [] }, current)?.document).toMatchObject({
      title: before.title,
      viewport: current.viewport,
    });
    expect(redoHistory({ past: [before], future: [after] }, current)?.document).toMatchObject({
      title: after.title,
      viewport: current.viewport,
    });
  });

  test('deletion records generated results without changing the undo snapshot', () => {
    const document = emptyDocument();
    document.nodes = [
      {
        id: 'image',
        type: 'image',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        title: 'generated',
        generation: { attemptId: 'attempt', prompt: 'image' },
      },
    ];
    const removed = removeNodes(document, ['image']);
    expect(removed.deletedGenerationIds).toEqual(['attempt']);
    expect(document.deletedGenerationIds).toBeUndefined();
    expect(removeNodes(removed, ['image']).deletedGenerationIds).toEqual(['attempt']);
    expect(
      undoHistory({ past: [document], future: [] }, removed)?.document.deletedGenerationIds
    ).toBeUndefined();
  });

  test('ships the selection and save guards in the page script', () => {
    const html = getCanvasPageHtml();
    expect(html).toContain('function saveAcknowledgement');
    expect(html).toContain('function nodesInMarquee');
    expect(html).toContain('function removeNodes');
    expect(html).toContain('makerCanvasUnsaved');
    expect(html).toContain('makerCanvasPendingImport');
    expect(html).toContain('waitForPendingAssets()');
    expect(html).toContain('host.publishUnsaved(dirty() || pendingAssetImports > 0');
    expect(html).toContain('if (!drag.additive) selected.clear()');
    expect(html).toContain('if (space || handMode() || event.button === 1) return;');
    expect(html).toContain("event.key.toLowerCase() === 'z'");
    expect(html).toContain('previous.viewport = { ...documentState.viewport }');
    expect(html).toContain('next.viewport = { ...documentState.viewport }');
    expect(html).toMatch(/'\/canvas-media\?path='\s*\+\s*encodeURIComponent\(assetPath\)/);
    expect(html).toContain('URL.revokeObjectURL');
    expect(html).not.toContain('callRemoteProxyTool');
  });
});
