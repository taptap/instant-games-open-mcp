/** Keep the underlying store read single-flight even if a caller stops waiting for it. */
export function createCanvasPollReads(now = Date.now) {
  const pending = new Map<string, Promise<unknown>>();
  const failures = new Map<string, { error: unknown; delay: number; retryAt: number }>();

  function read<T>(
    path: string,
    load: () => Promise<T>,
    { stopOnMissing = false, retryMissing = false } = {}
  ): Promise<T> {
    const running = pending.get(path);
    if (running) return running as Promise<T>;
    const failure = failures.get(path);
    const missing = (failure?.error as { status?: number } | undefined)?.status === 404;
    if (
      failure &&
      !(missing && retryMissing) &&
      ((missing && stopOnMissing) || now() < failure.retryAt)
    )
      return Promise.reject(failure.error);

    const request = Promise.resolve()
      .then(load)
      .then(
        (value) => {
          failures.delete(path);
          return value;
        },
        (error: unknown) => {
          const delay = Math.min(60000, failure ? failure.delay * 2 : 10000);
          failures.set(path, { error, delay, retryAt: now() + delay });
          throw error;
        }
      )
      .finally(() => pending.delete(path));
    pending.set(path, request);
    return request;
  }

  return {
    read,
    reset(path: string) {
      failures.delete(path);
    },
  };
}
