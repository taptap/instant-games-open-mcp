import { createWinterPreference } from '../../packages/maker-canvas/src/browser/winter/preference.js';

describe('winter preference watcher', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');

  afterEach(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as typeof globalThis & { window?: unknown }).window;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as typeof globalThis & { document?: unknown }).document;
  });

  it('refreshes on preference and page lifecycle events without scheduling expiry', () => {
    const windowListeners = new Map<string, EventListener>();
    const documentListeners = new Map<string, EventListener>();
    const setTimeout = jest.fn();
    const removeWindowListener = jest.fn((type: string) => windowListeners.delete(type));
    const removeDocumentListener = jest.fn((type: string) => documentListeners.delete(type));
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        addEventListener: jest.fn((type: string, listener: EventListener) =>
          windowListeners.set(type, listener)
        ),
        removeEventListener: removeWindowListener,
        setTimeout,
      },
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        addEventListener: jest.fn((type: string, listener: EventListener) =>
          documentListeners.set(type, listener)
        ),
        removeEventListener: removeDocumentListener,
      },
    });

    const update = jest.fn();
    const stop = createWinterPreference().watch(update);

    expect(update).toHaveBeenCalledTimes(1);
    expect(setTimeout).not.toHaveBeenCalled();
    windowListeners.get('pageshow')?.(new Event('pageshow'));
    documentListeners.get('visibilitychange')?.(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(3);

    stop();
    expect(removeWindowListener).toHaveBeenCalledWith('storage', expect.any(Function));
    expect(removeWindowListener).toHaveBeenCalledWith('pageshow', expect.any(Function));
    expect(removeDocumentListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

});
