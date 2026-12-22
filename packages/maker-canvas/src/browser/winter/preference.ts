export function createWinterPreference() {
  const key = 'maker-canvas-winter-2026';
  const deadline = new Date(2027, 2, 1).getTime();
  let fallback: boolean | undefined;

  return {
    get expired() {
      return Date.now() >= deadline;
    },
    get enabled(): boolean {
      if (this.expired) return false;
      try {
        return fallback ?? localStorage.getItem(key) !== 'off';
      } catch {
        return true;
      }
    },
    set enabled(value: boolean) {
      if (this.expired) return;
      try {
        localStorage.setItem(key, value ? 'on' : 'off');
        fallback = undefined;
      } catch {
        fallback = value;
      }
    },
    watch(update: () => void) {
      let timer: number;
      const handlers = {
        check() {
          window.clearTimeout(timer);
          const remaining = deadline - Date.now();
          if (remaining <= 0) handlers.stop();
          else timer = window.setTimeout(handlers.check, Math.min(remaining, 2147483647));
          update();
        },
        changed(event: StorageEvent) {
          if (event.key === key || event.key === null) update();
        },
        stop() {
          window.clearTimeout(timer);
          window.removeEventListener('storage', handlers.changed);
          window.removeEventListener('pageshow', handlers.check);
          document.removeEventListener('visibilitychange', handlers.check);
        },
      };
      window.addEventListener('storage', handlers.changed);
      window.addEventListener('pageshow', handlers.check);
      document.addEventListener('visibilitychange', handlers.check);
      handlers.check();
      return handlers.stop;
    },
  };
}
