import { describe, it, expect } from 'vitest';
import { pickGreeting, finishGreeting } from '../greeting';
import { keycapFor } from '../keycaps';
import type { SessionRecord } from '../storage';

const now = new Date(2026, 11, 9, 18, 0);
const session = (when: Date, extra: Partial<SessionRecord> = {}): SessionRecord => ({
  id: 'a', mode: 'quote', date: when.toISOString(), timeSec: 30, words: 24, chars: 120, wpm: 64, ...extra,
});
const greet = (record: SessionRecord, streak: number, showSpeed = true) =>
  pickGreeting({ history: [record], streak, mode: 'quote', showSpeed, now });

describe('welcome back', () => {
  it('says nothing without a session, or after a short break', () => {
    expect(pickGreeting({ history: [], streak: 0, mode: 'quote', showSpeed: true, now })).toBeNull();
    expect(greet(session(new Date(2026, 11, 9, 13, 0)), 3)).toBeNull();
  });

  it('counts today only once it has been practiced', () => {
    expect(greet(session(new Date(2026, 11, 9, 8, 0)), 3)?.text).toBe('Welcome back. Day 3 in a row.');
    expect(greet(session(new Date(2026, 11, 8, 8, 0)), 2)?.text)
      .toBe("Welcome back. Finish one today and that's 3 days in a row.");
  });

  it('recalls the last speed once the run of days is over, naming the author', () => {
    const greeting = greet(session(new Date(2026, 11, 1), { quoteId: 'q' }), 0)!;
    expect(greeting.quoteId).toBe('q');
    expect(finishGreeting(greeting, 'Michel de Montaigne'))
      .toBe('Welcome back. Last time, 64\u00a0wpm on Michel de Montaigne.');
    expect(finishGreeting(greeting, 'Proverb')).toBe('Welcome back. Last time, 64\u00a0wpm on a proverb.');
    expect(finishGreeting(greeting)).toBe('Welcome back. Last time, 64\u00a0wpm.');
  });

  it('leaves speeds out when the stats bar is hidden', () => {
    expect(greet(session(new Date(2026, 11, 1)), 0, false)?.text).toBe('Welcome back. Last time you typed 24 words.');
  });
});

describe('keycaps', () => {
  const key = (k: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) =>
    keycapFor({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

  it('answers to the keys the app answers to, and to nothing typed', () => {
    expect(key('Escape')).toBe('Esc');
    expect(key('Tab')).toBe('Tab');
    expect(key('Tab', { shiftKey: true })).toBeNull();
    expect(key('d', { metaKey: true })).toBe('Ctrl+D');
    expect(key('h', { ctrlKey: true })).toBe('Ctrl+H');
    expect(key('h', { metaKey: true })).toBeNull();
    expect(key('d')).toBeNull();
  });
});
