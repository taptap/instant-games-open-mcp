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

  it('refreshes on lifecycle events and schedules the expiry check', () => {
    const windowListeners = new Map<string, EventListener>();
    const documentListeners = new Map<string, EventListener>();
    const setTimeout = jest.fn((_handler: TimerHandler) => 1);
    const clearTimeout = jest.fn();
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
        clearTimeout,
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
    expect(setTimeout).toHaveBeenCalledTimes(1);
    windowListeners.get('pageshow')?.(new Event('pageshow'));
    documentListeners.get('visibilitychange')?.(new Event('visibilitychange'));
    expect(update).toHaveBeenCalledTimes(3);

    stop();
    expect(clearTimeout).toHaveBeenCalled();
    expect(removeWindowListener).toHaveBeenCalledWith('storage', expect.any(Function));
    expect(removeWindowListener).toHaveBeenCalledWith('pageshow', expect.any(Function));
    expect(removeDocumentListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  });

  it('notifies once when the open page crosses the cutoff', () => {
    const windowListeners = new Map<string, EventListener>();
    const documentListeners = new Map<string, EventListener>();
    let expiry: TimerHandler | undefined;
    const setTimeout = jest.fn((handler: TimerHandler) => {
      expiry = handler;
      return 1;
    });
    const clearTimeout = jest.fn();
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
        clearTimeout,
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
    let current = Date.now();
    const now = jest.spyOn(Date, 'now').mockImplementation(() => current);
    const update = jest.fn();

    createWinterPreference().watch(update);
    current = new Date(2027, 2, 1).getTime();
    (expiry as () => void)();

    expect(update).toHaveBeenCalledTimes(2);
    expect(removeWindowListener).toHaveBeenCalledWith('storage', expect.any(Function));
    now.mockRestore();
  });
});
