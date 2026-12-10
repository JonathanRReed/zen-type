// The keys drawn on screen move when the real keys do. Press Esc and the Esc
// keycap in the footer goes down with it. Anything carrying `data-key` takes
// part: the footer hints, and the shortcuts listed in the pause menu.
//
// It only watches. Nothing here calls preventDefault, and an ordinary typed
// character returns before touching the page.

/** A tap can be over in a frame or two. Hold the cap down long enough to see. */
const MIN_DOWN_MS = 140;
/** macOS sends no keyup for a letter released under Cmd, so every press expires. */
const MAX_DOWN_MS = 700;

// Module state, so a cap stays down across the page swap that Tab starts.
const down = new Map<string, { at: number; timer: number }>();

const paint = (): void => {
  document.querySelectorAll<HTMLElement>('[data-key]').forEach(el => {
    el.toggleAttribute('data-down', down.has(el.dataset.key ?? ''));
  });
};

const releaseIn = (name: string, at: number, ms: number): void => {
  window.clearTimeout(down.get(name)?.timer);
  const timer = window.setTimeout(() => {
    down.delete(name);
    paint();
  }, ms);
  down.set(name, { at, timer });
};

/** The keycap label a keydown answers to, or null for keys nothing draws. */
export function keycapFor(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string | null {
  const command = e.ctrlKey || e.metaKey;
  if (e.altKey) return null;
  if (e.key === 'Escape') return 'Esc';
  if (e.shiftKey) return null;
  if (e.key === 'Tab') return command ? null : 'Tab';
  if (!command) return null;
  const letter = e.key.toLowerCase();
  if (letter === 'd' || letter === 'p') return `Ctrl+${letter.toUpperCase()}`;
  // Cmd+H hides the window on a Mac; the app only answers to Ctrl+H.
  return letter === 'h' && !e.metaKey ? 'Ctrl+H' : null;
}

const onKeyDown = (e: KeyboardEvent): void => {
  if (e.repeat) return;
  const name = keycapFor(e);
  if (!name) return;
  releaseIn(name, performance.now(), MAX_DOWN_MS);
  paint();
};

const onKeyUp = (e: KeyboardEvent): void => {
  if (down.size === 0) return;
  const key = e.key === 'Escape' ? 'esc' : e.key.toLowerCase();
  const modifier = key === 'control' || key === 'meta';
  for (const [name, { at }] of down) {
    const matches = name.toLowerCase().split('+').pop() === key || (modifier && name.startsWith('Ctrl+'));
    if (matches) releaseIn(name, at, Math.max(0, MIN_DOWN_MS - (performance.now() - at)));
  }
};

// The footer's buttons do what their key does. Delegated, because the footer is
// static HTML that the router replaces on every navigation.
const onClick = (e: MouseEvent): void => {
  const opens = (e.target as Element | null)?.closest?.<HTMLElement>('[data-opens]')?.dataset.opens;
  if (opens) window.dispatchEvent(new CustomEvent(opens, { detail: true }));
};

// iOS only shows :active styles on a page that listens for touches.
const onTouchStart = (): void => {};

export function registerKeycaps(): () => void {
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('click', onClick);
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  paint();
  return () => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    document.removeEventListener('click', onClick);
    document.removeEventListener('touchstart', onTouchStart);
  };
}
