// Prompt of the day for Zen Mode: which prompt today is, and what the person
// has done with it. Everything here runs on the local calendar, so the prompt
// changes at the person's own midnight, and nothing leaves the browser.
//
// Saved state lives in localStorage under `zt.daily`, one object per local
// date: { "2026-12-10": { prompt: {...}, passage: {...} } }. This file owns
// the `prompt` field only. Other features keep their own fields in the same
// object, so every write reads the whole thing, changes one field and puts
// the rest back untouched.
//
// src/utils/daily.ts may hold the same date helpers for another daily
// feature. These are kept self-contained so the two can be merged later.

import { DAILY_PROMPTS, type DailyPrompt } from '../data/prompts';
import type { DeepestWord } from './deepestWord';

export const DAILY_STORAGE_KEY = 'zt.daily';

/** Words that count as having written to the prompt. */
export const PROMPT_GOAL_WORDS = 100;

/** Day 1 of the prompt schedule, as a local calendar date. */
const PROMPT_EPOCH_UTC = Date.UTC(2026, 11, 10);
const MS_PER_DAY = 86_400_000;

export interface DailyPromptRecord {
  /** Index into DAILY_PROMPTS that was shown that day. */
  index: number;
  /** Words written to the prompt's draft so far. */
  words: number;
  /** The draft the writing went into, once the person chose the prompt. */
  draftId?: string;
  /** When the words first reached PROMPT_GOAL_WORDS (epoch ms). */
  doneAt?: number;
  deepest?: DeepestWord | undefined;
  /** The person set the prompt aside for the rest of the day. */
  dismissed?: boolean;
}

type DailyDay = Record<string, unknown> & { prompt?: DailyPromptRecord };
type DailyStore = Record<string, DailyDay>;

/** "YYYY-MM-DD" for the local calendar date of `date`. */
export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Which day of the schedule the local date of `date` is: 1 on 2026-12-10,
 * 0 the day before. Counted from the calendar date alone, so a 23 or 25 hour
 * day around a clock change still counts as one.
 */
export function promptDayNumber(date: Date = new Date()): number {
  const localMidnightUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((localMidnightUtc - PROMPT_EPOCH_UTC) / MS_PER_DAY) + 1;
}

/** Index into a list of `count` prompts for a schedule day, wrapping both ways. */
export function promptIndexForDay(day: number, count: number): number {
  if (count <= 0) return 0;
  return (((day - 1) % count) + count) % count;
}

export interface TodaysPrompt {
  index: number;
  text: string;
  dateKey: string;
}

/** The prompt for the local date of `date`. */
export function promptForDate(date: Date = new Date(), prompts: readonly DailyPrompt[] = DAILY_PROMPTS): TodaysPrompt {
  const index = promptIndexForDay(promptDayNumber(date), prompts.length);
  return { index, text: prompts[index]?.text ?? '', dateKey: localDateKey(date) };
}

/** The prompt text at a saved index, or null if the list no longer has it. */
export function promptTextAt(index: number, prompts: readonly DailyPrompt[] = DAILY_PROMPTS): string | null {
  return prompts[index]?.text ?? null;
}

function readStore(): DailyStore {
  try {
    const raw = localStorage.getItem(DAILY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as DailyStore) : {};
  } catch {
    return {};
  }
}

function isRecord(value: unknown): value is DailyPromptRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<DailyPromptRecord>;
  return Number.isInteger(r.index) && typeof r.words === 'number';
}

/** The saved prompt state for one local date, if there is any. */
export function readDailyPromptRecord(dateKey: string): DailyPromptRecord | null {
  const entry = readStore()[dateKey]?.prompt;
  return isRecord(entry) ? entry : null;
}

export function deepestWordsByDraft(): Map<string, DeepestWord> {
  const words = new Map<string, DeepestWord>();
  for (const day of Object.values(readStore())) {
    const prompt = day?.prompt;
    if (prompt?.draftId && prompt.deepest) words.set(prompt.draftId, prompt.deepest);
  }
  return words;
}

/**
 * Merge `patch` into the prompt state for one local date and save it. Fields
 * other features keep for that date, and other dates, are left as they were.
 * Returns the saved record, or null if storage refused the write.
 */
export function writeDailyPromptRecord(
  dateKey: string,
  base: Pick<DailyPromptRecord, 'index'>,
  patch: Partial<DailyPromptRecord>,
): DailyPromptRecord | null {
  try {
    const store = readStore();
    const day: DailyDay = store[dateKey] && typeof store[dateKey] === 'object' ? store[dateKey] : {};
    const current = isRecord(day.prompt) ? day.prompt : { index: base.index, words: 0 };
    const next: DailyPromptRecord = { ...current, ...patch };
    store[dateKey] = { ...day, prompt: next };
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify(store));
    return next;
  } catch {
    return null;
  }
}

/** Words in a piece of writing, the way Zen Mode counts them. */
export function countWords(text: string): number {
  const matches = text.match(/[^\s.,!?;:]+/g);
  return matches ? matches.length : 0;
}

/** The title of the draft that writing to a prompt goes into. */
export function promptDraftTitle(text: string, date: Date = new Date()): string {
  const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${day}: ${text}`;
}
