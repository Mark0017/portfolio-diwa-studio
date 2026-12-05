/** Runs `callback` when the browser is idle (or after `timeout` ms at the latest). Returns a cancel function. */
export function whenIdle(callback: () => void, timeout = 2500): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(() => callback(), { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(callback, 800);
  return () => window.clearTimeout(id);
}
