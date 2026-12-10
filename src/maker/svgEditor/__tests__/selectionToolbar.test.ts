import type { SvgCanvasDocument, SvgTextItem } from '../model.js';

interface TestElement {
  textContent: string;
  children: TestElement[];
  dataset: Record<string, string>;
  style: Record<string, string>;
  hidden: boolean;
  disabled: boolean;
  setAttribute: jest.Mock;
  addEventListener(name: string, listener: () => void): void;
  click(): void;
  append(...children: TestElement[]): void;
  replaceChildren(): void;
}

function element(): TestElement {
  const listeners = new Map<string, () => void>();
  return {
    textContent: '',
    children: [],
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
    hidden: true,
    disabled: false,
    setAttribute: jest.fn(),
    addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
    click: () => listeners.get('click')?.(),
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren() {
      this.children = [];
    },
  };
}

test('keeps live font controls working across repeated clicks and save snapshots', () => {
  const text: SvgTextItem = {
    id: 'text-1',
    type: 'text',
    text: '第一行\n第二行',
    x: 0,
    y: 0,
    width: 180,
    height: 64,
    fontSize: 20,
  };
  const doc: SvgCanvasDocument = {
    schema: 1,
    id: 'canvas-1',
    title: 'Canvas',
    revision: 1,
    updatedAt: '',
    camera: { left: 0, top: 0, scale: 1 },
    nodes: [],
    items: [text],
  };
  const state = { doc, editingAssemblyId: null, historySeq: 0 };
  const getText = () => state.doc.items![0] as SvgTextItem;
  const selectedIds = new Set([text.id]);
  const undoStack: Array<{ items: SvgTextItem[] }> = [];
  const bar = element();
  const queueSave = jest.fn();
  const renderAll = jest.fn();
  const world = { querySelector: jest.fn(() => null) };
  const browserGlobals = globalThis as unknown as Record<string, unknown>;
  const { document, CSS } = browserGlobals;
  browserGlobals.document = { createElement: element };
  browserGlobals.CSS = { escape: (value: string) => value };
  try {
    jest.isolateModules(() => {
      jest.doMock('../client/editorState.js', () => ({
        state,
        selectedIds,
        undoStack,
        redoStack: [],
        camera: { scale: 1 },
        STROKE_COLORS: ['#123456'],
      }));
      jest.doMock('../client/editorDom.js', () => ({
        canvas: { clientWidth: 1000, clientHeight: 800 },
        world,
        selectionBar: element(),
        selectionBarDynamic: bar,
        selectionBarSingle: element(),
        importPanel: element(),
        deliverPanel: element(),
        composePanel: element(),
        shortcutsPanel: element(),
        undoBtn: element(),
        redoBtn: element(),
        makeSvgIcon: element,
      }));
      jest.doMock('../client/editorView.js', () => ({ renderAll }));
      jest.doMock('../client/canvasPersistence.js', () => ({
        markLayoutEdited: jest.fn(),
        queueSave,
      }));
      jest.doMock('../client/camera.js', () => ({ originX: () => 400, originY: () => 300 }));
      for (const moduleName of [
        'api',
        'assembly',
        'inspector',
        'stage',
        'dialogs',
        'clipboardActions',
        'toolbar',
      ]) {
        jest.doMock('../client/' + moduleName + '.js', () => ({}));
      }
      const { positionSelectionBar } =
        require('../client/canvasSelection.js') as typeof import('../client/canvasSelection.js');
      renderAll.mockImplementation(positionSelectionBar);
      positionSelectionBar();
      const plus = bar.children.find((btn) => btn.textContent === 'A+')!;
      const minus = bar.children.find((btn) => btn.textContent === 'A-')!;
      state.doc = structuredClone(state.doc);
      for (const size of [24, 28, 32, 36, 40]) {
        plus.click();
        expect(getText().fontSize).toBe(size);
        expect(bar.children).toContain(plus);
      }
      const grownHeight = getText().height;
      state.doc = structuredClone(state.doc);
      plus.click();
      expect(getText().fontSize).toBe(44);
      minus.click();
      expect(getText()).toMatchObject({ fontSize: 40, height: grownHeight });
      expect(undoStack.map((entry) => entry.items[0].fontSize)).toEqual([
        20, 24, 28, 32, 36, 40, 44,
      ]);
      expect(queueSave).toHaveBeenCalledTimes(7);
      expect(selectedIds.has(text.id)).toBe(true);
      const color = bar.children.find((btn) => btn.style.background === '#123456')!;
      state.doc = structuredClone(state.doc);
      color.click();
      expect(getText().color).toBe('#123456');
      getText().locked = true;
      plus.click();
      expect(getText().fontSize).toBe(40);
      expect(queueSave).toHaveBeenCalledTimes(8);
    });
  } finally {
    if (document === undefined) delete browserGlobals.document;
    else browserGlobals.document = document;
    if (CSS === undefined) delete browserGlobals.CSS;
    else browserGlobals.CSS = CSS;
  }
});
