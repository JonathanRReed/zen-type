import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DAILY_PROMPTS } from '../../data/prompts';
import {
  DAILY_STORAGE_KEY,
  countWords,
  localDateKey,
  promptDayNumber,
  promptForDate,
  promptIndexForDay,
  readDailyPromptRecord,
  writeDailyPromptRecord,
} from '../dailyPrompt';

const ORIGINAL_TZ = process.env.TZ;

function inZone<T>(tz: string, fn: () => T): T {
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
  }
}

describe('the prompt schedule', () => {
  it('starts on 2026-12-10 as day 1', () => {
    expect(promptDayNumber(new Date(2026, 11, 10, 0, 0))).toBe(1);
    expect(promptDayNumber(new Date(2026, 11, 10, 23, 59))).toBe(1);
    expect(promptDayNumber(new Date(2026, 11, 11, 0, 0))).toBe(2);
    expect(promptDayNumber(new Date(2026, 11, 9, 12, 0))).toBe(0);
    expect(promptForDate(new Date(2026, 11, 10, 9)).index).toBe(0);
    expect(promptForDate(new Date(2026, 11, 11, 9)).index).toBe(1);
  });

  it('wraps past the end of the list and before the start', () => {
    expect(promptIndexForDay(1, 5)).toBe(0);
    expect(promptIndexForDay(5, 5)).toBe(4);
    expect(promptIndexForDay(6, 5)).toBe(0);
    expect(promptIndexForDay(0, 5)).toBe(4);
    expect(promptIndexForDay(-4, 5)).toBe(0);
    expect(promptIndexForDay(3, 0)).toBe(0);
  });

  it('counts a clock-change day as one day', () => {
    inZone('America/New_York', () => {
      // 2027-03-14 is 23 hours long in New York, 2027-11-07 is 25.
      const before = promptDayNumber(new Date(2027, 2, 13, 23, 30));
      expect(promptDayNumber(new Date(2027, 2, 14, 0, 30))).toBe(before + 1);
      expect(promptDayNumber(new Date(2027, 2, 14, 23, 30))).toBe(before + 1);
      expect(promptDayNumber(new Date(2027, 2, 15, 0, 30))).toBe(before + 2);
      const fall = promptDayNumber(new Date(2027, 10, 7, 0, 30));
      expect(promptDayNumber(new Date(2027, 10, 7, 23, 30))).toBe(fall);
      expect(promptDayNumber(new Date(2027, 10, 8, 0, 30))).toBe(fall + 1);
    });
  });

  it('follows the local calendar, so the same instant can be two different days', () => {
    // 2026-12-10 at 06:00 UTC: still the 9th in Los Angeles, already the 10th in Auckland.
    const instant = Date.UTC(2026, 11, 10, 6, 0);
    const la = inZone('America/Los_Angeles', () => {
      const d = new Date(instant);
      return { key: localDateKey(d), day: promptDayNumber(d) };
    });
    const auckland = inZone('Pacific/Auckland', () => {
      const d = new Date(instant);
      return { key: localDateKey(d), day: promptDayNumber(d) };
    });
    expect(la).toEqual({ key: '2026-12-09', day: 0 });
    expect(auckland).toEqual({ key: '2026-12-10', day: 1 });
  });

  it('keeps every earlier day on the same prompt when prompts are appended', () => {
    const longer = [...DAILY_PROMPTS, { kind: 'play' as const, text: 'An extra prompt.' }, { kind: 'memory' as const, text: 'Another.' }];
    for (let day = 1; day <= DAILY_PROMPTS.length; day++) {
      expect(promptIndexForDay(day, longer.length)).toBe(promptIndexForDay(day, DAILY_PROMPTS.length));
    }
    expect(longer[promptIndexForDay(DAILY_PROMPTS.length + 1, longer.length)]?.text).toBe('An extra prompt.');
  });
});

describe('the prompts', () => {
  it('has at least 180, all different', () => {
    expect(DAILY_PROMPTS.length).toBeGreaterThanOrEqual(180);
    expect(new Set(DAILY_PROMPTS.map(p => p.text)).size).toBe(DAILY_PROMPTS.length);
  });

  it('never puts two of a kind on neighbouring days, including the wrap', () => {
    DAILY_PROMPTS.forEach((p, i) => {
      const next = DAILY_PROMPTS[(i + 1) % DAILY_PROMPTS.length]!;
      expect(`${i}:${p.kind}`).not.toBe(`${i}:${next.kind}`);
    });
  });

  it('uses no em dashes or exclamation marks, and each ends as a sentence', () => {
    for (const { text } of DAILY_PROMPTS) {
      expect(text).not.toMatch(/[—–!]/);
      expect(text).toMatch(/[.?]$/);
      expect(text.length).toBeLessThan(110);
    }
  });
});

describe('saved prompt state', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('reads back what was written', () => {
    expect(readDailyPromptRecord('2026-12-10')).toBeNull();
    writeDailyPromptRecord('2026-12-10', { index: 0 }, { draftId: 'draft_1' });
    writeDailyPromptRecord('2026-12-10', { index: 0 }, { words: 42 });
    expect(readDailyPromptRecord('2026-12-10')).toEqual({ index: 0, words: 42, draftId: 'draft_1' });
  });

  it('keeps fields and dates it does not own', () => {
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({
      '2026-12-09': { passage: { done: true } },
      '2026-12-10': { passage: { index: 3, wpm: 71 } },
    }));
    writeDailyPromptRecord('2026-12-10', { index: 0 }, { words: 5 });
    const saved = JSON.parse(localStorage.getItem(DAILY_STORAGE_KEY)!);
    expect(saved['2026-12-09']).toEqual({ passage: { done: true } });
    expect(saved['2026-12-10']).toEqual({ passage: { index: 3, wpm: 71 }, prompt: { index: 0, words: 5 } });
  });

  it('starts over from junk in storage instead of throwing', () => {
    localStorage.setItem(DAILY_STORAGE_KEY, 'not json');
    expect(readDailyPromptRecord('2026-12-10')).toBeNull();
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ '2026-12-10': { prompt: { index: 'x' } } }));
    expect(readDailyPromptRecord('2026-12-10')).toBeNull();
    expect(writeDailyPromptRecord('2026-12-10', { index: 2 }, { words: 1 })).toEqual({ index: 2, words: 1 });
  });
});

describe('countWords', () => {
  it('counts words the way the writing line commits them', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  \n')).toBe(0);
    expect(countWords('still water runs ')).toBe(3);
    expect(countWords("hello, world.\n\nIt's late")).toBe(4);
  });
});
