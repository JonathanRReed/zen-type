import type { SessionRecord } from './storage';

export interface TimedKey {
  index: number;
  at: number;
  correct: boolean;
}

interface WordRhythm {
  word: string;
  wpm: number | null;
  missed: boolean;
}

export interface Rhythm {
  words: WordRhythm[];
  slowest: WordRhythm | null;
  fastest: WordRhythm | null;
  scars: ReadonlySet<number>;
  offsets: number[];
}

export function phraseAroundWord(text: string, index: number): string {
  const words = Array.from(text.matchAll(/\S+/gu));
  if (!words[index]) return '';
  const count = words.length <= 5 ? 3 : 5;
  const start = Math.max(0, Math.min(index - Math.floor(count / 2), words.length - count));
  const last = words[Math.min(start + count - 1, words.length - 1)]!;
  return text.slice(words[start]!.index, last.index + last[0].length);
}

export function analyzeRhythm(text: string, keys: readonly TimedKey[]): Rhythm {
  const firstKeyAt = keys[0]?.at ?? 0;
  const offsets = new Array<number>(text.length).fill(0);
  const scars = new Set<number>();
  for (const key of keys) {
    offsets[key.index] = key.at - firstKeyAt;
    if (!key.correct) scars.add(key.index);
  }
  // Retyping a letter moves its timestamp later. The ghost waits there
  // through the correction before it can move past it again.
  for (let i = 1; i < offsets.length; i++) {
    offsets[i] = Math.max(offsets[i]!, offsets[i - 1]!);
  }

  const matches = Array.from(text.matchAll(/\S+/gu));
  const words: WordRhythm[] = [];
  let slowest: WordRhythm | null = null;
  let fastest: WordRhythm | null = null;
  let previousEnd = 0;
  for (const [i, match] of matches.entries()) {
    const word = match[0];
    const end = match.index + word.length;
    const endAt = offsets[end - 1]!;
    const duration = endAt - previousEnd;
    // The first key starts the clock. Every later word includes the time
    // since the end of its predecessor, including the pause at the space.
    const chars = i === 0 ? word.length - 1 : word.length;
    const wpm = duration > 0 && chars > 0 ? Math.round(chars * 12_000 / duration) : null;
    const nextStart = matches[i + 1]?.index ?? text.length;
    let missed = false;
    for (let index = i === 0 ? 0 : match.index; index < nextStart && !missed; index++) {
      missed = scars.has(index);
    }
    const point = { word, wpm, missed };
    words.push(point);
    if (wpm !== null) {
      if (i > 0 && (slowest?.wpm == null || wpm < slowest.wpm)) slowest = point;
      if (fastest?.wpm == null || wpm > fastest.wpm) fastest = point;
    }
    previousEnd = endAt;
  }
  return { words, slowest, fastest, scars, offsets };
}

/** The first character the last attempt had yet to type at this time. */
export function ghostCursorAt(offsets: readonly number[], elapsedMs: number): number {
  let left = 0;
  let right = offsets.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (offsets[middle]! <= elapsedMs) left = middle + 1;
    else right = middle;
  }
  return left;
}

export function recentQuoteAverage(history: readonly Pick<SessionRecord, 'mode' | 'wpm'>[]): number | null {
  const speeds: number[] = [];
  for (let i = history.length - 1; i >= 0 && speeds.length < 20; i--) {
    const { mode, wpm } = history[i]!;
    if (mode === 'quote' && wpm !== undefined && Number.isFinite(wpm) && wpm > 0) speeds.push(wpm);
  }
  return speeds.length >= 3 ? speeds.reduce((sum, wpm) => sum + wpm, 0) / speeds.length : null;
}
