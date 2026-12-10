import React, { useEffect, useState } from 'react';
import { getHints, markHint, getHistory, getSettings, getStreak, setJSON } from '../utils/storage';
import { pickGreeting, finishGreeting, type Greeting } from '../utils/greeting';
import { IconClose } from './icons';

// One quiet line over the stage. A first visit gets a word on how to start. A
// return, hours after the last session, gets greeted by what happened then, at
// most once a day. Either way it marks itself as seen the moment it is decided,
// so a reload does not bring it back, and it leaves as soon as a key lands.

const GREETED_KEY = 'zt.greeted';
const FIRST_RUN_MS = 20_000;
const GREETING_MS = 8_000;

const firstRunText = (mode: 'zen' | 'quote'): string => {
  const touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  if (mode === 'quote') return touch ? 'The clock waits for your first key.' : 'Just start typing. The clock starts on your first key.';
  return touch ? 'Tap the line below and write.' : 'Just start writing. Each word drifts up when you finish it.';
};

/** Today's greeting for a returning visitor, or null. Claims the day. */
const claimGreeting = (mode: 'zen' | 'quote'): Greeting | null => {
  const today = new Date().toDateString();
  if (localStorage.getItem(GREETED_KEY) === JSON.stringify(today)) return null;
  const greeting = pickGreeting({
    history: getHistory(),
    streak: getStreak(),
    mode,
    showSpeed: getSettings().showStats,
  });
  if (greeting) setJSON(GREETED_KEY, today);
  return greeting;
};

const authorOf = async (quoteId: string): Promise<string | undefined> => {
  const { loadQuotes } = await import('../utils/quotes');
  return (await loadQuotes()).find(q => q.id === quoteId)?.author;
};

const FirstRunHint: React.FC<{ mode: 'zen' | 'quote' }> = ({ mode }) => {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    let greeting: Greeting | null = null;
    let firstRun = false;
    try {
      firstRun = !getHints().firstRun;
      if (firstRun) markHint('firstRun');
      else greeting = claimGreeting(mode);
    } catch {
      return;
    }
    if (!firstRun && !greeting) return;

    // `done` also covers the key that lands while the author is being looked up.
    let done = false;
    let timer: number | undefined;
    const hide = () => {
      done = true;
      setText(null);
    };
    const show = (line: string, ms: number) => {
      if (done) return;
      setText(line);
      timer = window.setTimeout(hide, ms);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) hide();
    };
    window.addEventListener('keydown', onKey);

    if (firstRun) {
      show(firstRunText(mode), FIRST_RUN_MS);
    } else if (greeting) {
      const found = greeting;
      if (found.quoteId) {
        authorOf(found.quoteId)
          .catch(() => undefined)
          .then(author => show(finishGreeting(found, author), GREETING_MS));
      } else {
        show(finishGreeting(found), GREETING_MS);
      }
    }

    return () => {
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [mode]);

  if (!text) return null;

  return (
    <div className="first-run-hint" role="status">
      <span>{text}</span>
      <button type="button" onClick={() => setText(null)} aria-label="Dismiss hint">
        <IconClose width={14} height={14} />
      </button>
    </div>
  );
};

export default FirstRunHint;
