import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import {
  dailyDateKey, dailyMidnight, dailyNumber, dailyWriters, formatDailyShare, parseDailyHash,
  pickDailyPassage, readDaily, recordDailyFinish, resolveDailyDate, updateDailyPassage,
} from '../daily';
import { quoteLength, type Quote } from '../quotes';
import { buildRhythmGrid } from '../rhythm';
import { getHistory, getPracticeDays } from '../storage';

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

  test('parses only complete calendar dates and rejects rollover', () => {
    expect(parseDailyHash('#2028-02-29')).toBe('2028-02-29');
    for (const hash of ['#2027-02-29', '#2026-11-31', '#2026-13-01', '#2026-12-00', '#2026-12-1', '#2026-12-10/']) {
      expect(parseDailyHash(hash)).toBeNull();
    }
  });

  test('updates idle dates at midnight and preserves a passage once it starts', () => {
    expect(resolveDailyDate(key, '')).toEqual({ kind: 'passage', date: key });
    expect(resolveDailyDate('2026-12-11', '')).toEqual({ kind: 'passage', date: '2026-12-11' });
    expect(resolveDailyDate('2026-12-11', '', key)).toEqual({ kind: 'passage', date: key });
    expect(resolveDailyDate('2026-12-11', '#2026-12-10')).toEqual({ kind: 'passage', date: key });
    expect(resolveDailyDate(key, '#2026-12-11')).toEqual({ kind: 'future', date: '2026-12-11' });
    expect(resolveDailyDate(key, '#2026-12-09')).toEqual({ kind: 'before-launch' });
    expect(resolveDailyDate(key, '#2026-02-30')).toEqual({ kind: 'invalid' });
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

  test('uses equal-count groups, group medians, and inclusive cutoffs', () => {
    expect(buildRhythmGrid([0, 79, 80, 100, 119, 120, 200, 100, 100, null])).toBe('·▁▄▄▄██▄▄·');
    expect(buildRhythmGrid([40, 100, 160, 100, 100, 100, 100, 100, 100, 100, 100, 100])).toBe('▁▄█▄▄▄▄▄▄▄');
    expect(buildRhythmGrid([1, 100, 600, ...Array<number>(27).fill(100)])).toBe('▄▄▄▄▄▄▄▄▄▄');
    expect(buildRhythmGrid([72, null])).toBe('····▄·····');
    expect(buildRhythmGrid([0, null, Infinity])).toBe('··········');
  });

  test('shares the date and grid with speed excluded by default', () => {
    const result = { ...run, id: 'secret-writer', guess: 'right' as const, rhythm: '▄▁▄█▄▁▄█▄▁' };
    const share = formatDailyShare('2026-12-21', result);
    expect(share.split('\n')).toEqual([
      'Zen Typer · Daily Passage No. 12 · 2026-12-21',
      '▄ ▁ ▄ █ ▄',
      '▁ ▄ █ ▄ ▁',
      'Writer guessed',
      'https://zentype.jonathanrreed.com/daily/#2026-12-21',
    ]);
    expect(share).not.toContain('secret-writer');
    expect(formatDailyShare('2026-12-21', result, true)).toContain('72 wpm, 98%');
    expect(formatDailyShare(key, run)).toContain('· · · · ▁\n· · · · █');
  });

  test('updates the passage without changing prompt data or other days', async () => {
    localStorage.setItem('zt.daily', JSON.stringify({ [key]: { prompt: { text: 'Keep this' } }, '2026-12-09': { future: true } }));
    expect((await updateDailyPassage(key, () => run)).saved).toBe(true);
    await updateDailyPassage(key, previous => ({ ...previous!, guess: 'right' }));
    expect(readDaily()).toEqual({
      [key]: { prompt: { text: 'Keep this' }, passage: { ...run, guess: 'right' } },
      '2026-12-09': { future: true },
    });
  });

  test('saves an archive result under its passage date and records practice on the finish day', async () => {
    localStorage.clear();
    const finishDay = '2026-12-12';
    const summary = {
      mode: 'quote' as const, quoteId: run.id, wordsTyped: 10, charactersTyped: 60,
      startedAt: new Date(2026, 11, 12, 10, 0), endedAt: new Date(2026, 11, 12, 10, 0, 12),
      wpm: run.wpm, accuracy: run.accuracy,
    };
    const first = await recordDailyFinish(key, summary, [50, null], true);
    const saved = first.log[key]?.passage;
    expect(saved).toMatchObject({ playedLate: true, finishedOn: finishDay, finishedAt: summary.endedAt.toISOString(), rhythm: '····▄·····' });
    expect(first.log[finishDay]).toBeUndefined();
    const replay = await recordDailyFinish(key, { ...summary, wpm: 100 }, [100], true);
    expect(replay.log[key]?.passage).toEqual({ ...saved, practice: 1 });
    expect(replay.practiceRun?.wpm).toBe(100);
    expect(getHistory().map(entry => dailyDateKey(new Date(entry.date)))).toEqual([finishDay, finishDay]);
    expect(getPracticeDays()).toEqual([finishDay]);

    const midnight = await recordDailyFinish('2026-12-11', {
      ...summary, startedAt: new Date(2026, 11, 11, 23, 59, 55), endedAt: new Date(2026, 11, 12, 0, 0, 7),
    }, [], true);
    expect(midnight.log['2026-12-11']?.passage).toMatchObject({ playedLate: false, finishedOn: finishDay });
  });
});
