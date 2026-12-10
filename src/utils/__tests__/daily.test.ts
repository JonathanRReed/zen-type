import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { dailyDateKey, dailyMidnight, dailyNumber, dailyWriters, formatDailyShare, pickDailyPassage, readDaily, updateDailyPassage } from '../daily';
import { quoteLength, type Quote } from '../quotes';

const quotes = JSON.parse(readFileSync('public/quotes.json', 'utf8')) as Quote[];
const key = '2026-12-10';
const run = { id: 'quote-1', wpm: 72, accuracy: 98, seconds: 12, guess: null, rhythm: [15, 30], practice: 0 };

describe('daily dates', () => {
  test('uses the local calendar date and numbers launch day as one', () => {
    const date = new Date(2026, 11, 10, 0, 30);
    expect(dailyDateKey(date)).toBe(key);
    expect(dailyNumber(dailyDateKey(date))).toBe(1);
    expect(dailyNumber('2026-12-09')).toBe(0);
    expect(dailyNumber('2027-01-01')).toBe(23);
  });

  test.each([
    ['America/Los_Angeles', '2026-12-10T02:00:00Z', '2026-12-09'],
    ['Pacific/Auckland', '2026-12-10T02:00:00Z', '2026-12-10'],
  ])('uses the local date in %s', (timezone, instant, expected) => {
    vi.stubEnv('TZ', timezone);
    try {
      expect(dailyDateKey(new Date(instant))).toBe(expected);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test('advances one calendar day even when midnight is 23 or 25 hours away', () => {
    vi.stubEnv('TZ', 'America/New_York');
    try {
      for (const [date, hours] of [['2027-03-14', 23], ['2027-11-07', 25]] as const) {
        const midnight = dailyMidnight(date, 0);
        const next = dailyMidnight(date, 1);
        expect((next.getTime() - midnight.getTime()) / 3_600_000).toBe(hours);
        expect(dailyNumber(dailyDateKey(next)) - dailyNumber(date)).toBe(1);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('daily passages', () => {
  test('freezes day one and the rest of the schedule across pool growth and reordering', () => {
    const grown = [...quotes, { id: 'another-01', text: 'A new quote.', author: 'Another writer' }].reverse();
    const schedule = Array.from({ length: 322 }, (_, i) => pickDailyPassage(quotes, i + 1)!);
    expect(schedule[0]?.id).toBe('lao-tzu-08');
    expect(new Set(schedule.map(quote => quote.id)).size).toBe(322);
    expect(schedule.filter(quote => quoteLength(quote.text) !== 'long').length).toBeGreaterThan(schedule.length * 0.7);
    for (const [i, quote] of schedule.entries()) {
      const next = schedule[(i + 1) % schedule.length]!;
      expect(quote.author).not.toBe(next.author);
      expect(quoteLength(quote.text)).not.toBe(quoteLength(next.text));
      expect(pickDailyPassage(grown, i + 1)).toEqual(quote);
    }
    expect(pickDailyPassage(quotes, 323)).toEqual(schedule[0]);
  });

  test('offers four distinct writers with one correct answer and skips proverbs', () => {
    const passage = pickDailyPassage(quotes, 1)!;
    const choices = dailyWriters(quotes, passage, 1);
    expect(new Set(choices).size).toBe(4);
    expect(choices).toContain(passage.author);
    expect(dailyWriters([...quotes].reverse(), passage, 1)).toEqual(choices);
    expect(dailyWriters(quotes, quotes.find(quote => quote.author === 'Proverb')!, 1)).toEqual([]);
  });

  test('shares only the daily number, result and a capped rhythm', () => {
    const share = formatDailyShare(12, { ...run, id: 'secret-writer', guess: 'right', rhythm: Array.from({ length: 27 }, (_, i) => i) });
    expect(share.split('\n')).toEqual([
      'Zen Typer daily No. 12',
      '72 wpm, 98%, writer guessed',
      expect.stringMatching(/^[▁▂▃▄▅▆▇█]{12}$/u),
      'zentype.jonathanrreed.com/daily',
    ]);
    expect(share).not.toContain('secret-writer');
  });

  test('updates the passage without changing prompt data or other days', () => {
    localStorage.setItem('zt.daily', JSON.stringify({ [key]: { prompt: { text: 'Keep this' } }, '2026-12-09': { future: true } }));
    expect(updateDailyPassage(key, () => run).saved).toBe(true);
    updateDailyPassage(key, previous => ({ ...previous!, guess: 'right' }));
    expect(readDaily()).toEqual({
      [key]: { prompt: { text: 'Keep this' }, passage: { ...run, guess: 'right' } },
      '2026-12-09': { future: true },
    });
  });
});
