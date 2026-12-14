import type { SvgArtboardNode } from '../model.js';

class ElementStub extends EventTarget {
  className = '';
  textContent = '';
  disabled = false;
  src = '';
  children: ElementStub[] = [];
  parent?: ElementStub;

  setAttribute() {}

  append(...children: ElementStub[]) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }

  replaceChildren(...children: ElementStub[]) {
    this.children = [];
    this.append(...children);
  }

  remove() {
    const parent = this.parent;
    if (parent) parent.children = parent.children.filter((child) => child !== this);
  }

  click() {
    if (!this.disabled) this.dispatchEvent(new Event('click'));
  }
}

const sessionsPath = '/api/urhox-wasm/sessions';

function session(id: string) {
  return new Response(
    JSON.stringify({
      ok: true,
      sessionId: id,
      playerUrl: '/player?id=' + id,
      embedPlayerUrl: '/embed?id=' + id,
    })
  );
}

function flush() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

function mountPreview() {
  const globalDescriptors = ['document', 'window'].map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const
  );
  const body = new ElementStub();
  const openTab = jest.fn();
  const fetchMock = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(null, { status: 204 }));
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { body, createElement: () => new ElementStub() },
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { open: openTab } });
  const node = {
    id: 'board',
    title: 'Board',
    spec: { particle: { defaultEffectId: 'effect' } },
  } as SvgArtboardNode;
  const container = new ElementStub();
  jest.isolateModules(() => {
    jest.doMock('../client/api.js', () => ({ showToast: jest.fn() }));
    jest.doMock('../client/editorState.js', () => ({
      inlineCache: new Map([[node.id, { svg: '<svg/>' }]]),
      state: { doc: { nodes: [node] } },
    }));
    const { renderParticleInspectorSection } = require('../client/particleInspector.js');
    renderParticleInspectorSection(container, node);
  });
  return {
    body,
    openTab,
    fetchMock,
    open: () => {
      container.children[0].children[0].click();
      const dialog = body.children[0].children[0];
      const [refresh, detach, close] = dialog.children[0].children[1].children;
      return { refresh, detach, close, content: dialog.children[1] };
    },
    restore: () => {
      fetchMock.mockRestore();
      for (const [key, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    },
  };
}

describe('particle preview WASM session ownership', () => {
  let preview: ReturnType<typeof mountPreview>;
  beforeEach(() => {
    preview = mountPreview();
  });
  afterEach(() => {
    preview.restore();
  });

  test('closing releases the embedded session', async () => {
    preview.fetchMock.mockResolvedValueOnce(session('first'));
    const modal = preview.open();
    await flush();
    modal.close.click();
    expect(preview.body.children).toHaveLength(0);
    expect(preview.fetchMock).toHaveBeenLastCalledWith(sessionsPath + '/first', {
      method: 'DELETE',
    });
  });

  test('hot refresh releases the embedded session before creating its replacement', async () => {
    preview.fetchMock
      .mockResolvedValueOnce(session('first'))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(session('next'));
    const modal = preview.open();
    await flush();
    modal.refresh.click();
    await flush();
    expect(preview.fetchMock).toHaveBeenNthCalledWith(2, sessionsPath + '/first', {
      method: 'DELETE',
    });
    expect(preview.fetchMock).toHaveBeenNthCalledWith(
      3,
      sessionsPath,
      expect.objectContaining({ method: 'POST' })
    );
    expect(modal.content.children[0].src).toBe('/embed?id=next');
  });

  test.each(['close', 'refresh'] as const)('releases a late response after %s', async (action) => {
    let finish!: (response: Response) => void;
    preview.fetchMock
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        })
      )
      .mockResolvedValueOnce(
        action === 'refresh' ? session('next') : new Response(null, { status: 204 })
      );
    const modal = preview.open();
    await flush();
    modal[action].click();
    await flush();
    finish(session('late'));
    await flush();
    expect(preview.fetchMock).toHaveBeenLastCalledWith(sessionsPath + '/late', {
      method: 'DELETE',
    });
    if (action === 'refresh') expect(modal.content.children[0].src).toBe('/embed?id=next');
    else expect(preview.body.children).toHaveLength(0);
  });

  test.each(['close', 'refresh'] as const)(
    'leaves a session opened in a new tab alive after %s',
    async (action) => {
      preview.fetchMock
        .mockResolvedValueOnce(session('detached'))
        .mockResolvedValueOnce(session('next'));
      const modal = preview.open();
      await flush();
      modal.detach.click();
      expect(preview.openTab).toHaveBeenCalledWith('/player?id=detached', '_blank', 'noopener');
      modal[action].click();
      await flush();
      expect(preview.fetchMock).not.toHaveBeenCalledWith(sessionsPath + '/detached', {
        method: 'DELETE',
      });
      if (action === 'refresh') {
        modal.close.click();
        expect(preview.fetchMock).toHaveBeenLastCalledWith(sessionsPath + '/next', {
          method: 'DELETE',
        });
      }
    }
  );
});
