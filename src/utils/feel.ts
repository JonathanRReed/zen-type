import type { SceneEcho } from '../data/echoes';

// The page answering back. Typing surfaces and controls report what just
// happened here; the scene (and anything else that wants to react) listens.
// Positions are viewport fractions, x from the left and y from the top, so a
// listener never has to know which element the moment came from.
//
// "If you go up to a wall and shoot it, it feels like the wall is ignoring
// me." Gabe Newell, on why Half-Life has bullet decals. Every input here gets
// its mark.

export type FeelKind =
  /** A word typed clean, or a word finished in Zen Mode. */
  | 'word'
  /** A word with a scene response in Zen Mode. */
  | 'echo'
  /** A wrong key in Quote Mode. */
  | 'miss'
  /** The end of a sentence. */
  | 'sentence'
  /** A finished quote. */
  | 'finish'
  /** A finished quote that beat the best speed on record. */
  | 'best'
  /** A click or tap on the empty scene. */
  | 'poke';

export interface FeelDetail {
  kind: FeelKind;
  /** 0..1 across the viewport. */
  x: number;
  /** 0..1 down the viewport. */
  y: number;
  echo?: SceneEcho;
}

export const FEEL_EVENT = 'feel';

/** A tap felt in the hand, on phones that can (Android; iOS has no vibrate). */
const HAPTICS: Partial<Record<FeelKind, number | number[]>> = {
  finish: 14,
  best: [14, 70, 22],
};

export function feel(kind: FeelKind, x = 0.5, y = 0.5, echo?: SceneEcho): void {
  if (typeof window === 'undefined') return;
  const pattern = HAPTICS[kind];
  if (pattern !== undefined && typeof navigator.vibrate === 'function' && window.matchMedia?.('(pointer: coarse)').matches) {
    try { navigator.vibrate(pattern); } catch { /* blocked without a recent gesture */ }
  }
  window.dispatchEvent(new CustomEvent<FeelDetail>(FEEL_EVENT, { detail: { kind, x, y, ...(echo && { echo }) } }));
}

/** Report a moment at an element's position on screen (its centre-left edge for text). */
export function feelAt(kind: FeelKind, el: Element | null | undefined): void {
  if (typeof window === 'undefined') return;
  if (!el) {
    feel(kind);
    return;
  }
  const r = el.getBoundingClientRect();
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  feel(kind, (r.left + r.width / 2) / w, (r.top + r.height / 2) / h);
}

export function onFeel(listener: (detail: FeelDetail) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => listener((e as CustomEvent<FeelDetail>).detail);
  window.addEventListener(FEEL_EVENT, handler);
  return () => window.removeEventListener(FEEL_EVENT, handler);
}
