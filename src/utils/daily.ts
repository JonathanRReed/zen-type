import { dailyBlankWords } from '../data/daily-blanks';
import { DAILY_ORDER } from './daily-order';
import type { Quote } from './quotes';
import { buildRhythmGrid, type TimedKey } from './rhythm';
import { recordSession, type SessionSummary } from './storage';
import type { TypingBlank, TypingState } from './typingEngine';

export const DAILY_STORAGE_KEY = 'zt.daily';
export const DAILY_START = '2026-12-10';

const DAY_MS = 86_400_000;
const CHECKPOINT_KEY = 'zt.daily.inProgress';
const scheduledIds = new Set(DAILY_ORDER);

export type DailyGuess = 'right' | 'wrong' | 'skipped' | null;
export interface DailyBlank extends TypingBlank {
  word: string;
  index: number;
}

interface BlankResult {
  word: string;
  found: boolean;
}

interface SlowestPosition {
  word: number;
  total: number;
}

export interface DailyRun {
  id: string;
  wpm: number;
  accuracy: number;
  seconds: number;
  guess: DailyGuess;
  tries?: number;
  misses?: string[];
  rhythm: string | number[];
  slowest?: SlowestPosition;
  blank?: BlankResult;
  practice: number;
  playedLate?: boolean;
  finishedAt?: string;
  finishedOn?: string;
}

export type DailyLog = Record<string, { passage?: DailyRun; prompt?: unknown }>;

export interface DailyCheckpoint {
  state: TypingState;
  keys: TimedKey[];
}

export function readDailyCheckpoint(date: string, passage: Quote) {
  try {
    const raw = sessionStorage.getItem(CHECKPOINT_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as {
      date: string; id: string; plain: boolean; practice: boolean;
      state: Omit<TypingState, 'errors'> & { errors: number[] }; keys: TimedKey[];
    };
    if (saved.date !== date || saved.id !== passage.id || saved.state.complete || !saved.state.startedAt ||
      saved.state.cursor < 0 || saved.state.cursor > passage.text.length ||
      !Array.isArray(saved.state.errors) || !Array.isArray(saved.keys)) return;
    return { ...saved, state: { ...saved.state, errors: new Set(saved.state.errors), lastChar: '', lastTs: 0 } };
  } catch { return undefined; }
}

export function saveDailyCheckpoint(date: string, id: string, plain: boolean, practice: boolean, { state, keys }: DailyCheckpoint) {
  try {
    if (state.startedAt !== null && !state.complete) {
      sessionStorage.setItem(CHECKPOINT_KEY, JSON.stringify({ date, id, plain, practice, state: { ...state, errors: [...state.errors] }, keys }));
    }
  } catch { /* Session storage is optional. */ }
}

export function clearDailyCheckpoint(date: string) {
  try {
    const raw = sessionStorage.getItem(CHECKPOINT_KEY);
    if (raw && JSON.parse(raw).date === date) sessionStorage.removeItem(CHECKPOINT_KEY);
  } catch { /* Session storage is optional. */ }
}

type DailyDate =
  | { kind: 'passage' | 'future'; date: string }
  | { kind: 'invalid' | 'before-launch' };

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

export function parseDailyHash(hash: string): string | null {
  if (!/^#\d{4}-\d{2}-\d{2}$/u.test(hash)) return null;
  const key = hash.slice(1);
  const date = new Date(key);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key ? key : null;
}

export function resolveDailyDate(today: string, hash: string, pinned?: string): DailyDate {
  if (pinned) return { kind: 'passage', date: pinned };
  const date = hash && hash !== '#app' ? parseDailyHash(hash) : today;
  if (!date) return { kind: 'invalid' };
  if (date < DAILY_START) return { kind: 'before-launch' };
  return { kind: date > today ? 'future' : 'passage', date };
}

export function pickDailyPassage(quotes: readonly Quote[], number: number): Quote | undefined {
  if (number < 1) return undefined;
  const id = DAILY_ORDER[(number - 1) % DAILY_ORDER.length];
  return quotes.find(quote => quote.id === id);
}

export function twistFor(dateKey: string): 'blank' | undefined {
  return new Date(dateKey).getUTCDay() === 4 ? 'blank' : undefined;
}

export function pickDailyBlank(dateKey: string, passage: Quote): DailyBlank | undefined {
  const word = dailyBlankWords[passage.id];
  if (twistFor(dateKey) !== 'blank' || !word || !/^[a-z]{3,}$/u.test(word)) return;
  const words = [...passage.text.matchAll(/\S+/gu)];
  const mentions = passage.text.toLowerCase().match(new RegExp(`\\b${word}\\b`, 'gu'));
  if (mentions?.length !== 1) return;
  const match = words.find(entry => entry[0].replace(/[.,;:!?]+$/u, '') === word);
  if (!match) return;
  const index = words.indexOf(match);
  if (index === 0 || index === words.length - 1) return;
  return { start: match.index, end: words[index + 1]!.index, word, index };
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
    (typeof value.rhythm === 'string' ? /^[▁▄█·]{10}$/u.test(value.rhythm) :
      Array.isArray(value.rhythm) && value.rhythm.every(isNumber));
}

function normalizeDailyRun(run: DailyRun): DailyRun {
  const { tries, misses, slowest, blank, ...rest } = run;
  const validTries = tries === 1 || tries === 2 || tries === 3;
  return {
    ...rest,
    ...(validTries ? { tries } : run.guess === 'right' || run.guess === 'wrong' ? { tries: 1 } : {}),
    ...(Array.isArray(misses) ? { misses: [...new Set(misses.filter(name => typeof name === 'string'))].slice(0, 3) } : {}),
    ...(slowest && Number.isInteger(slowest.word) && Number.isInteger(slowest.total) &&
      slowest.total >= 5 && slowest.word >= 2 && slowest.word <= slowest.total ? { slowest } : {}),
    ...(blank && typeof blank.word === 'string' && /^\p{L}+$/u.test(blank.word) &&
      typeof blank.found === 'boolean' ? { blank } : {}),
  };
}

export function parseDailyLog(value: unknown): DailyLog {
  const log: DailyLog = {};
  if (!isObject(value)) return log;
  for (const [key, entry] of Object.entries(value)) {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(key) || !isObject(entry)) continue;
    const { passage, ...other } = entry;
    log[key] = isDailyRun(passage) ? { ...other, passage: normalizeDailyRun(passage) } : other;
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

export async function updateDailyPassage(
  key: string,
  update: (previous: DailyRun | undefined) => DailyRun,
  unsaved?: DailyRun,
): Promise<{ log: DailyLog; saved: boolean }> {
  const write = () => {
    const log = readDaily();
    const entry = log[key];
    const passage = update(unsaved ?? entry?.passage);
    log[key] = { ...entry, passage };
    try {
      localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(log));
      return { log, saved: true };
    } catch {
      return { log, saved: false };
    }
  };
  // Lock the whole log because both the run and the guess update a shared key.
  try {
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return await navigator.locks.request(DAILY_STORAGE_KEY, write);
    }
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error;
  }
  return write();
}

export async function recordDailyFinish(
  date: string,
  summary: SessionSummary & { quoteId: string },
  speeds: readonly (number | null)[],
  canGuess: boolean,
  { unsaved, blank }: { unsaved?: DailyRun; blank?: BlankResult } = {},
): Promise<{ log: DailyLog; saved: boolean; practiceRun: DailyRun | null }> {
  const slowest = slowestPosition(speeds);
  const attempt: DailyRun = {
    id: summary.quoteId,
    wpm: summary.wpm ?? 0,
    accuracy: summary.accuracy ?? 100,
    seconds: Math.max(0, (summary.endedAt.getTime() - summary.startedAt.getTime()) / 1000),
    guess: canGuess ? null : 'skipped',
    rhythm: buildRhythmGrid(speeds),
    ...(slowest ? { slowest } : {}),
    ...(blank ? { blank } : {}),
    practice: 0,
    playedLate: date < dailyDateKey(summary.startedAt),
    finishedAt: summary.endedAt.toISOString(),
    finishedOn: dailyDateKey(summary.endedAt),
  };
  let practiceRun: DailyRun | null = null;
  const saved = await updateDailyPassage(date, previous => {
    if (!previous) return attempt;
    practiceRun = attempt;
    return { ...previous, practice: previous.practice + 1 };
  }, unsaved);
  try { recordSession(summary); } catch (error) { console.error('Failed to record daily session', error); }
  return { ...saved, practiceRun };
}

function slowestPosition(speeds: readonly (number | null)[]): SlowestPosition | undefined {
  if (speeds.length < 5) return;
  let lowest = Infinity;
  let word = 0;
  for (let i = 1; i < speeds.length; i++) {
    const speed = speeds[i];
    if (speed != null && speed > 0 && speed < lowest) {
      lowest = speed;
      word = i + 1;
    }
  }
  return word ? { word, total: speeds.length } : undefined;
}

export function dailySlowest(run: DailyRun): SlowestPosition | undefined {
  return run.slowest ?? (Array.isArray(run.rhythm) ? slowestPosition(run.rhythm) : undefined);
}

export function writerGuessLine(run: DailyRun): string {
  if (run.guess === 'wrong') return 'Writer revealed';
  if (run.guess === 'right') {
    const ordinal = run.tries === 3 ? '3rd' : run.tries === 2 ? '2nd' : '1st';
    return `Writer on the ${ordinal} guess`;
  }
  return '';
}

export function formatDailyShare(date: string, run: DailyRun, includeSpeed = false): string {
  const grid = typeof run.rhythm === 'string' ? run.rhythm : buildRhythmGrid(run.rhythm);
  const slowest = dailySlowest(run);
  return [
    `Zen Typer · Daily Passage No. ${dailyNumber(date)} · ${date}`,
    [...grid.slice(0, 5)].join(' '),
    [...grid.slice(5)].join(' '),
    writerGuessLine(run),
    slowest ? `Slowest at word ${slowest.word} of ${slowest.total}` : '',
    run.blank ? run.blank.found ? 'Found the missing word' : 'Wrote my own word' : '',
    includeSpeed ? `${run.wpm} wpm, ${run.accuracy}%` : '',
    `https://zentype.jonathanrreed.com/daily/#${date}`,
  ].filter(Boolean).join('\n');
}
