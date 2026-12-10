import { describe, expect, it } from 'vitest';
import { analyzeRhythm, ghostCursorAt, phraseAroundWord, recentQuoteAverage } from '../rhythm';

describe('phraseAroundWord', () => {
  const passage = 'One two three,  four five six seven eight.';

  it('keeps the selected word with up to five whole words and their punctuation', () => {
    expect(phraseAroundWord(passage, 0)).toBe('One two three,  four five');
    expect(phraseAroundWord(passage, 4)).toBe('three,  four five six seven');
    expect(phraseAroundWord(passage, 7)).toBe('four five six seven eight.');
  });

  it('uses all available words in a short text and validates the word index', () => {
    expect(phraseAroundWord('  Stay here.  ', 1)).toBe('Stay here.');
    expect(phraseAroundWord('One two three four five.', 2)).toBe('two three four');
    expect(phraseAroundWord(passage, -1)).toBe('');
    expect(phraseAroundWord(passage, 8)).toBe('');
  });
});

describe('analyzeRhythm', () => {
  it('charges pauses to the next word and leaves the first word out of the slowest ranking', () => {
    const text = 'I type calmly';
    const keys = [...text].map((_, index) => ({
      index,
      at: index <= 5 ? 1000 + index * 100 : 1500 + (index - 5) * 500,
      correct: true,
    }));
    const rhythm = analyzeRhythm(text, keys);
    expect(rhythm.words.map(({ word, wpm }) => [word, wpm])).toEqual([
      ['I', null], ['type', 96], ['calmly', 21],
    ]);
    expect(rhythm.slowest?.word).toBe('calmly');
  });

  it('keeps corrected misses and their cost in the word timing and ghost', () => {
    const rhythm = analyzeRhythm('go on', [
      { index: 0, at: 500, correct: true },
      { index: 1, at: 600, correct: false },
      { index: 2, at: 700, correct: false },
      { index: 1, at: 900, correct: true },
      { index: 2, at: 1000, correct: true },
      { index: 3, at: 1100, correct: true },
      { index: 4, at: 1200, correct: true },
    ]);
    expect(rhythm.scars).toEqual(new Set([1, 2]));
    expect(rhythm.words.map(({ missed }) => missed)).toEqual([true, false]);
    expect(rhythm.offsets).toEqual([0, 400, 500, 600, 700]);
    expect(ghostCursorAt(rhythm.offsets, 399)).toBe(1);
    expect(ghostCursorAt(rhythm.offsets, 400)).toBe(2);
    expect(ghostCursorAt(rhythm.offsets, 700)).toBe(5);
  });

  it('handles a burst delivered at one instant without inventing speed', () => {
    const text = 'a b';
    const rhythm = analyzeRhythm(text, [...text].map((_, index) => ({ index, at: 100, correct: true })));
    expect(rhythm.words.map(({ wpm }) => wpm)).toEqual([null, null]);
    expect(rhythm.slowest).toBeNull();
    expect(ghostCursorAt(rhythm.offsets, 0)).toBe(3);
    expect(analyzeRhythm('', []).words).toEqual([]);
  });
});

describe('recentQuoteAverage', () => {
  it('uses the last 20 measured quote speeds and requires at least three', () => {
    const quote = (wpm: number) => ({ mode: 'quote' as const, wpm });
    expect(recentQuoteAverage([quote(30), { mode: 'zen', wpm: 100 }, quote(40), quote(0)])).toBeNull();
    expect(recentQuoteAverage([quote(200), ...Array.from({ length: 19 }, () => quote(30)), quote(50)])).toBe(31);
  });
});
