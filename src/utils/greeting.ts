// One line for someone coming back: where their run of days stands, or how the
// last session went. Built only from what this browser has recorded.

import type { SessionRecord } from './storage';

/** A reload or a coffee break is not a return. */
const AWAY_MS = 6 * 60 * 60 * 1000;

export interface Greeting {
  text: string;
  /** Set when the line ends on a speed, so the author can be named after it. */
  quoteId?: string;
}

interface GreetingInput {
  history: SessionRecord[];
  streak: number;
  mode: 'zen' | 'quote';
  /** False when the stats bar is hidden: then no speeds are mentioned. */
  showSpeed: boolean;
  now?: Date;
}

export function pickGreeting({ history, streak, mode, showSpeed, now = new Date() }: GreetingInput): Greeting | null {
  const last = history[history.length - 1];
  if (!last) return null;
  const then = new Date(last.date);
  const away = now.getTime() - then.getTime();
  if (!(away >= AWAY_MS)) return null;

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);

  if (then.toDateString() === now.toDateString() && streak >= 2) {
    return { text: `Welcome back. Day ${streak} in a row.` };
  }
  if (then.toDateString() === yesterday.toDateString() && streak >= 1) {
    const action = mode === 'quote' ? 'Finish one' : 'Write a little';
    return { text: `Welcome back. ${action} today and that's ${streak + 1} days in a row.` };
  }
  if (showSpeed && last.wpm) {
    // The number stays with its unit when the line wraps on a phone.
    return { text: `Welcome back. Last time, ${last.wpm}\u00a0wpm`, ...(last.quoteId ? { quoteId: last.quoteId } : {}) };
  }
  if (last.words > 1) {
    const verb = last.mode === 'zen' ? 'wrote' : 'typed';
    return { text: `Welcome back. Last time you ${verb} ${last.words.toLocaleString()} words.` };
  }
  return null;
}

/** Close the sentence a speed greeting leaves open. */
export function finishGreeting(greeting: Greeting, author?: string): string {
  if (greeting.text.endsWith('.')) return greeting.text;
  if (!author) return `${greeting.text}.`;
  return `${greeting.text} on ${author === 'Proverb' ? 'a proverb' : author}.`;
}
