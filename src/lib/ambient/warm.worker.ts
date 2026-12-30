// Opens a WebGL context nobody draws with, so the browser starts its graphics
// stack from this thread instead of from the one that handles typing. It
// waits to be told, because typing may have begun while this file downloaded.
onmessage = () => {
  new OffscreenCanvas(1, 1).getContext('webgl2');
  postMessage('warm');
};
postMessage('loaded');

export {};
