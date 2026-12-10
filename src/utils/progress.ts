import { dailyDateKey, dailyMidnight, type DailyLog } from './daily';
import type { Quote } from './quotes';
import { computeStreak, type SessionRecord } from './storage';

interface DayActivity {
  count: number;
  words: number;
  passage: boolean;
  prompt: boolean;
}

interface CalendarDay extends DayActivity {
  key: string;
  future: boolean;
}

const emptyDay: DayActivity = { count: 0, words: 0, passage: false, prompt: false };

function completedPrompt(value: unknown): boolean {
  if (!value || typeof value !== 'object' || !('doneAt' in value)) return false;
  return typeof value.doneAt === 'number' && Number.isFinite(value.doneAt) && value.doneAt > 0;
}

export function buildPracticeCalendar(history: SessionRecord[], daily: DailyLog, now = new Date()) {
  const today = dailyDateKey(now);
  const perDay = new Map<string, DayActivity>();
  for (const record of history) {
    const date = new Date(record.date);
    if (!Number.isFinite(date.getTime())) continue;
    const key = dailyDateKey(date);
    if (key > today) continue;
    const day = perDay.get(key) ?? { ...emptyDay };
    day.count += 1;
    day.words += record.words;
    perDay.set(key, day);
  }
  for (const [key, entry] of Object.entries(daily)) {
    const passage = Boolean(entry.passage);
    const prompt = completedPrompt(entry.prompt);
    if ((!passage && !prompt) || key > today || dailyDateKey(dailyMidnight(key, 0)) !== key) continue;
    perDay.set(key, { ...perDay.get(key) ?? emptyDay, passage, prompt });
  }

  // End on Saturday so the columns always start on Sunday.
  const weeks: CalendarDay[][] = [];
  const monthLabels: Array<{ index: number; label: string }> = [];
  const cursor = dailyMidnight(today, 7 - now.getDay() - 16 * 7);
  let lastMonth = -1;
  for (let w = 0; w < 16; w++) {
    const week: CalendarDay[] = [];
    for (let d = 0; d < 7; d++) {
      const key = dailyDateKey(cursor);
      const future = key > today;
      week.push({ ...perDay.get(key) ?? emptyDay, key, future });
      if (!future && cursor.getMonth() !== lastMonth) {
        lastMonth = cursor.getMonth();
        if ((monthLabels.at(-1)?.index ?? -2) < w - 1) {
          monthLabels.push({ index: w, label: cursor.toLocaleDateString(undefined, { month: 'short' }) });
        } else if (monthLabels.length === 1) {
          monthLabels[0] = { index: w, label: cursor.toLocaleDateString(undefined, { month: 'short' }) };
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }

  return { weeks, monthLabels, daysPracticed: perDay.size, consecutiveDays: computeStreak([...perDay.keys()], now) };
}

interface WriterMet {
  author: string;
  count: number;
  firstMet: string;
}

export function getWritersMet(history: SessionRecord[], quotes: ReadonlyArray<Pick<Quote, 'id' | 'author'>>): WriterMet[] {
  const authors = new Map(quotes.map(quote => [quote.id, quote.author]));
  const writers = new Map<string, WriterMet>();
  // Daily Passage also records its completion as a quote session.
  for (const record of history) {
    if (record.mode !== 'quote' || !record.quoteId) continue;
    const author = authors.get(record.quoteId)?.trim();
    const time = Date.parse(record.date);
    if (!author || author === 'Proverb' || !Number.isFinite(time)) continue;
    const writer = writers.get(author);
    if (!writer) {
      writers.set(author, { author, count: 1, firstMet: record.date });
    } else {
      writer.count += 1;
      if (time < Date.parse(writer.firstMet)) writer.firstMet = record.date;
    }
  }
  return [...writers.values()].sort((a, b) => Date.parse(a.firstMet) - Date.parse(b.firstMet));
}
