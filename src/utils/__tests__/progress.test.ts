import { expect, test } from 'vitest';
import { readDaily } from '../daily';
import { buildPracticeCalendar, getWritersMet } from '../progress';
import type { SessionRecord } from '../storage';

const today = new Date(2026, 11, 15, 12);
const passage = { id: 'lao-tzu-08', wpm: 50, accuracy: 98, seconds: 20, guess: null, rhythm: [], practice: 0 };

function session(day: number, mode: SessionRecord['mode'], quoteId?: string): SessionRecord {
  return {
    id: `${day}-${mode}`,
    date: new Date(2026, 11, day, 23, 30).toISOString(),
    mode,
    timeSec: 20,
    words: 12,
    chars: 60,
    ...(quoteId ? { quoteId } : {}),
  };
}

test('counts distinct local practice days across sessions and daily completions', () => {
  const history = [session(12, 'quote'), session(14, 'zen'), session(14, 'quote')];
  const daily = {
    '2026-12-14': { passage },
    '2026-12-15': { prompt: { index: 4, words: 100, doneAt: today.getTime() } },
  };
  const calendar = buildPracticeCalendar(history, daily, today);
  expect(calendar.daysPracticed).toBe(3);
  expect(calendar.consecutiveDays).toBe(2);
  expect(buildPracticeCalendar(history, {}, new Date(2026, 11, 17)).consecutiveDays).toBe(0);
  expect(buildPracticeCalendar([], {}, today).daysPracticed).toBe(0);
});

test('marks Daily Passage and completed prompts separately, including on days outside session history', () => {
  const prompt = { index: 1, words: 80, doneAt: today.getTime() - 1000 };
  localStorage.setItem('zt.daily', JSON.stringify({
    '2026-12-11': { passage },
    '2026-12-12': { prompt },
    '2026-12-13': { passage, prompt },
    '2026-12-14': { passage: { id: passage.id }, prompt: { index: 3, words: 8, dismissed: true } },
  }));

  const cells = buildPracticeCalendar([], readDaily(), today).weeks.flat();
  const find = (day: number) => cells.find(cell => cell.key === `2026-12-${day}`);
  expect(find(11)).toMatchObject({ passage: true, prompt: false, count: 0 });
  expect(find(12)).toMatchObject({ passage: false, prompt: true, count: 0 });
  expect(find(13)).toMatchObject({ passage: true, prompt: true, count: 0 });
  expect(find(14)).toMatchObject({ passage: false, prompt: false, count: 0 });
});

test('groups finished passages by writer and orders the shelf by the earliest session', () => {
  const quotes = [
    { id: 'eliot-01', author: 'George Eliot' },
    { id: 'eliot-02', author: 'George Eliot' },
    { id: 'lao-tzu-08', author: 'Lao Tzu' },
    { id: 'proverb-01', author: 'Proverb' },
  ];
  const eliotFirst = session(10, 'quote', 'eliot-01');
  const daily = session(12, 'quote', 'lao-tzu-08');
  const history = [
    session(15, 'quote', 'eliot-02'), daily, eliotFirst,
    session(11, 'zen', 'lao-tzu-08'), session(13, 'quote', 'custom-1'), session(14, 'quote'),
    session(15, 'quote', 'proverb-01'), { ...eliotFirst, date: 'invalid' },
  ];

  expect(getWritersMet(history, quotes)).toEqual([
    { author: 'George Eliot', count: 2, firstMet: eliotFirst.date },
    { author: 'Lao Tzu', count: 1, firstMet: daily.date },
  ]);
});
