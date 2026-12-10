import { DAILY_ORDER } from './daily-order';
import type { Quote } from './quotes';

export const DAILY_STORAGE_KEY = 'zt.daily';
export const DAILY_START = '2026-12-10';

const DAY_MS = 86_400_000;
const scheduledIds = new Set(DAILY_ORDER);

export type DailyGuess = 'right' | 'wrong' | 'skipped' | null;
export interface DailyRun {
  id: string;
  wpm: number;
  accuracy: number;
  seconds: number;
  guess: DailyGuess;
  rhythm: number[];
  practice: number;
}

export type DailyLog = Record<string, { passage?: DailyRun; prompt?: unknown }>;

export function dailyDateKey(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, '0')}`;
}

export function dailyMidnight(key: string, offset: number): Date {
  const [year, month, day] = key.split('-').map(Number) as [number, number, number];
  return new Date(year, month - 1, day + offset);
}

export function dailyNumber(key: string): number {
  // Compare civil dates on a UTC calendar so a short or long local day
  // can't shift the passage number.
  return (Date.parse(key) - Date.parse(DAILY_START)) / DAY_MS + 1;
}

export function pickDailyPassage(quotes: readonly Quote[], number: number): Quote | undefined {
  if (number < 1) return undefined;
  const id = DAILY_ORDER[(number - 1) % DAILY_ORDER.length];
  return quotes.find(quote => quote.id === id);
}

function hash(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return value >>> 0;
}

export function dailyWriters(quotes: readonly Quote[], passage: Quote, number: number): string[] {
  if (passage.author === 'Proverb') return [];
  const ranked = new Map<string, number>();
  const tags = new Set(passage.tags);
  for (const quote of quotes) {
    if (!scheduledIds.has(quote.id) || quote.author === 'Proverb' || quote.author === passage.author) continue;
    const affinity = quote.tags?.filter(tag => tags.has(tag)).length ?? 0;
    ranked.set(quote.author, Math.max(ranked.get(quote.author) ?? 0, affinity));
  }
  const order = (salt: string, a: string, b: string) =>
    hash(`${number}/${salt}/${a}`) - hash(`${number}/${salt}/${b}`) || (a === b ? 0 : a < b ? -1 : 1);
  const others = [...ranked.keys()].sort((a, b) =>
    ranked.get(b)! - ranked.get(a)! || order('choices', a, b)).slice(0, 3);
  return [passage.author, ...others].sort((a, b) => order('position', a, b));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isDailyRun(value: unknown): value is DailyRun {
  return isObject(value) && typeof value.id === 'string' &&
    isNumber(value.wpm) && isNumber(value.accuracy) && value.accuracy <= 100 &&
    isNumber(value.seconds) && isNumber(value.practice) &&
    (value.guess === null || value.guess === 'right' || value.guess === 'wrong' || value.guess === 'skipped') &&
    Array.isArray(value.rhythm) && value.rhythm.every(isNumber);
}

export function parseDailyLog(value: unknown): DailyLog {
  const log: DailyLog = {};
  if (!isObject(value)) return log;
  for (const [key, entry] of Object.entries(value)) {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(key) || !isObject(entry)) continue;
    const { passage, ...other } = entry;
    log[key] = isDailyRun(passage) ? { ...other, passage } : other;
  }
  return log;
}

export function readDaily(): DailyLog {
  try {
    return parseDailyLog(JSON.parse(localStorage.getItem(DAILY_STORAGE_KEY) ?? '{}'));
  } catch {
    return {};
  }
}

export function updateDailyPassage(
  key: string,
  update: (previous: DailyRun | undefined) => DailyRun,
  unsaved?: DailyRun,
): { log: DailyLog; saved: boolean } {
  const log = readDaily();
  const entry = log[key];
  const passage = update(entry?.passage ?? unsaved);
  log[key] = { ...entry, passage };
  try {
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(log));
    return { log, saved: true };
  } catch {
    return { log, saved: false };
  }
}

const BLOCKS = '▁▂▃▄▅▆▇█';

export function formatDailyShare(number: number, run: DailyRun): string {
  const count = Math.min(12, run.rhythm.length);
  const bins = Array.from({ length: count }, (_, i) => {
    const group = run.rhythm.slice(Math.floor(i * run.rhythm.length / count), Math.floor((i + 1) * run.rhythm.length / count));
    return group.reduce((sum, speed) => sum + speed, 0) / group.length;
  });
  const low = Math.min(...bins);
  const span = Math.max(...bins) - low;
  const rhythm = bins.map(speed => BLOCKS[span ? Math.round(7 * (speed - low) / span) : 3]).join('');
  const guess = run.guess === 'right' ? ', writer guessed' : run.guess === 'wrong' ? ', writer revealed' : '';
  return [
    `Zen Typer daily No. ${number}`,
    `${run.wpm} wpm, ${run.accuracy}%${guess}`,
    rhythm,
    'zentype.jonathanrreed.com/daily',
  ].filter(Boolean).join('\n');
}
