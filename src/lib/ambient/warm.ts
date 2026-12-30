/**
 * The first getContext('webgl2') of a visit waits for the browser to start
 * its graphics stack: up to a second on a cold machine, longer without a GPU,
 * and nothing else on the page runs meanwhile. Let a worker do that wait. The
 * scene's own context then opens in a few milliseconds.
 *
 * Both the worker's start and `open` go through `whenQuiet`, so neither lands
 * in a typing burst. Returns a function that cancels whatever is left.
 */
export function warmGraphics(whenQuiet: (next: () => void) => void, open: () => void): () => void {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    whenQuiet(open);
    return () => {};
  }
  const worker = new Worker(new URL('./warm.worker.ts', import.meta.url), { type: 'module' });
  const detach = () => { worker.onmessage = worker.onerror = null; };
  const finish = () => {
    detach();
    whenQuiet(() => {
      open();
      // Only now: the worker's context is what keeps the graphics stack up.
      worker.terminate();
    });
  };
  worker.onmessage = ({ data }) => {
    if (data === 'loaded') whenQuiet(() => worker.postMessage('start'));
    else finish();
  };
  // An old browser or a failed download is no reason to go without a scene.
  worker.onerror = finish;
  return () => {
    detach();
    worker.terminate();
  };
}
