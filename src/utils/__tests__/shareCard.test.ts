import { describe, it, expect } from 'vitest';
import { cardSentence, cardFigures, fitQuote, fitSentence, measureFigures, passageHeight, ROW_GAP } from '../shareCard';
import { describeMistakes } from '../typingEngine';

// jsdom has no canvas. Text is measured at half an em per character, which is
// close to Newsreader's average and keeps the arithmetic easy to follow.
function fakeContext(): CanvasRenderingContext2D {
  let size = 16;
  return {
    set font(value: string) { size = Number(/(\d+)px/.exec(value)?.[1] ?? 16); },
    get font() { return `${size}px serif`; },
    measureText: (text: string) => ({ width: text.length * size * 0.5 }),
  } as unknown as CanvasRenderingContext2D;
}

const WIDTH = 1200 - 84 * 2;

describe('the card figures', () => {
  it('keeps a streak above one as the last, quiet item', () => {
    const figures = cardFigures({ timeSec: 60, wpm: 50, accuracy: 100, streak: 4 });
    expect(figures).toHaveLength(4);
    expect(figures[3]).toEqual({ value: '4', label: 'days in a row', quiet: true });
    expect(cardFigures({ timeSec: 60, wpm: 50, accuracy: 100, streak: 1 })).toHaveLength(3);
  });
});

describe('fitting the passage', () => {
  it('fits a very long custom text inside the space, ending in an ellipsis', () => {
    const long = 'The mind is not a vessel to be filled but a fire to be kindled. '.repeat(40).trim();
    const height = passageHeight(true);
    const fit = fitQuote(fakeContext(), long, WIDTH, height);
    expect(fit.size).toBe(24);
    expect(fit.lines.length * fit.size * 1.3).toBeLessThanOrEqual(height);
    expect(fit.lines.at(-1)?.endsWith('…')).toBe(true);
    for (const line of fit.lines) expect(line.length * fit.size * 0.5).toBeLessThanOrEqual(WIDTH);
  });

  it('fits a paragraph without cutting it when it can', () => {
    const paragraph = 'The mind is not a vessel to be filled but a fire to be kindled, and the person who has learned to listen has learned the first lesson of a long and patient craft that takes a lifetime to finish properly.';
    const fit = fitQuote(fakeContext(), paragraph, WIDTH, passageHeight(true));
    expect(fit.lines.join(' ')).toBe(paragraph);
    expect(fit.size).toBeGreaterThanOrEqual(30);
  });
});

describe('the bottom row', () => {
  const measure = (ctx: CanvasRenderingContext2D, size: number, text: string) => {
    ctx.font = `400 ${size}px serif`;
    return ctx.measureText(text).width;
  };

  it('steps a longer sentence down before cutting it', () => {
    const ctx = fakeContext();
    // 36 characters: 540 wide at 30, 486 at 27.
    const fit = fitSentence(ctx, '2 wrong keys, 1 early space, so on.', 500);
    expect(fit.size).toBe(27);
    expect(fit.text).toBe('2 wrong keys, 1 early space, so on.');
  });

  it('never runs the worst sentence under the figures, even with a streak', () => {
    const ctx = fakeContext();
    const figures = measureFigures(ctx, { timeSec: 754, wpm: 118, accuracy: 87, streak: 365 });
    const room = WIDTH - figures.width - ROW_GAP;
    const sentence = cardSentence({ mistakes: describeMistakes({ slip: 12, skip: 3, extra: 2 }) });
    expect(sentence).toBe('12 wrong keys, 3 early spaces, 2 missed spaces.');
    // Too long for the room even at the smallest size: the case being guarded.
    expect(measure(ctx, 22, sentence)).toBeGreaterThan(room);
    const fit = fitSentence(ctx, sentence, room);
    expect(fit.size).toBe(22);
    expect(fit.text.endsWith('…')).toBe(true);
    expect(fit.text).toMatch(/^12 wrong keys(, 3 early spaces)?…$/);
    expect(measure(ctx, fit.size, fit.text)).toBeLessThanOrEqual(room);
  });

  it('cuts inside a word only when not even one word fits', () => {
    const ctx = fakeContext();
    const fit = fitSentence(ctx, 'Unbelievably', 80);
    expect(fit.text.endsWith('…')).toBe(true);
    expect(measure(ctx, fit.size, fit.text)).toBeLessThanOrEqual(80);
  });
});
