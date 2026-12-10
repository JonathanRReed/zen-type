import { useEffect, useEffectEvent, useRef, useState } from 'react';
import DailyCalendar from './DailyCalendar';
import DailyShare from './DailyShare';
import PassageCredit from './PassageCredit';
import QuoteTyper from './QuoteTyper';
import {
  dailyDateKey, dailyMidnight, dailyNumber, dailyWriters, formatDailyShare,
  pickDailyPassage, readDaily, updateDailyPassage, type DailyRun,
} from '../utils/daily';
import { feelAt } from '../utils/feel';
import { markInteractiveReady } from '../utils/interactiveReady';
import { recordSession, type SessionSummary } from '../utils/storage';
import type { Quote } from '../utils/quotes';
import type { Rhythm } from '../utils/rhythm';

function useLocalClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const current = new Date();
      setNow(current);
      timer = window.setTimeout(tick, 60_000 - current.getTime() % 60_000);
    };
    timer = window.setTimeout(tick, 60_000 - Date.now() % 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

function timeUntilMidnight(key: string, now: Date): string {
  const minutes = Math.max(1, Math.ceil((dailyMidnight(key, 1).getTime() - now.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

function DailyFigures({ run }: { run: DailyRun }) {
  const seconds = Math.round(run.seconds);
  return (
    <dl className="result-figures">
      <div><dt>Words a minute</dt><dd>{run.wpm}</dd></div>
      <div><dt>Accuracy</dt><dd>{run.accuracy}<small>%</small></dd></div>
      <div><dt>Time</dt><dd>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</dd></div>
    </dl>
  );
}

export default function DailyPassage({ quotes }: { quotes: Quote[] }) {
  const now = useLocalClock();
  const today = dailyDateKey(now);
  const [log, setLog] = useState(readDaily);
  const [day, setDay] = useState<string | null>(() => log[today]?.passage ? today : null);
  const date = day ?? today;
  const number = dailyNumber(date);
  const start = () => setDay(date);
  const [practice, setPractice] = useState(false);
  const [lastPractice, setLastPractice] = useState<DailyRun | null>(null);
  const [saved, setSaved] = useState(true);
  const [reveal, setReveal] = useState(false);
  const [finishedHere, setFinishedHere] = useState(false);
  const guessButtons = useRef<HTMLDivElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const run = log[date]?.passage;
  const passage = (run && quotes.find(quote => quote.id === run.id)) || pickDailyPassage(quotes, number);
  const writers = passage ? dailyWriters(quotes, passage, number) : [];
  const guessing = !!run && run.guess === null && !practice;
  const resultVisible = !!run && !practice;

  useEffect(() => markInteractiveReady('typing'), []);
  useEffect(() => {
    if (guessing) guessButtons.current?.querySelector('button')?.focus();
    else if (finishedHere && resultVisible) resultHeading.current?.focus({ preventScroll: true });
  }, [finishedHere, guessing, resultVisible]);

  const guess = (writer: string, button: HTMLButtonElement) => {
    if (!passage || !run) return;
    const answer = writer === passage.author ? 'right' : 'wrong';
    let landed = false;
    const next = updateDailyPassage(date, previous => {
      const initial = previous ?? run;
      if (initial.guess !== null) return initial;
      landed = true;
      return { ...initial, guess: answer };
    }, saved ? undefined : run);
    if (landed) feelAt(answer === 'right' ? 'best' : 'finish', button);
    setFinishedHere(true);
    setReveal(landed);
    setSaved(next.saved);
    setLog(next.log);
  };

  const onGuessKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector('[aria-modal="true"], [role="menu"]')) return;
    if (!/^[1-4]$/u.test(event.key)) return;
    const index = Number(event.key) - 1;
    const button = guessButtons.current?.querySelectorAll('button')[index];
    const writer = writers[index];
    if (!button || !writer) return;
    event.preventDefault();
    guess(writer, button);
  });

  useEffect(() => {
    if (!guessing) return;
    const onKey = (event: KeyboardEvent) => onGuessKey(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guessing]);

  const finish = (summary: SessionSummary, rhythm: Rhythm) => {
    if (!passage) return;
    const attempt: DailyRun = {
      id: passage.id,
      wpm: summary.wpm ?? 0,
      accuracy: summary.accuracy ?? 100,
      seconds: Math.max(0, (summary.endedAt.getTime() - summary.startedAt.getTime()) / 1000),
      guess: writers.length === 4 ? null : 'skipped',
      rhythm: rhythm.words.map(word => word.wpm ?? 0),
      practice: 0,
    };
    let first = false;
    const next = updateDailyPassage(date, previous => {
      if (previous) return { ...previous, practice: previous.practice + 1 };
      first = true;
      return attempt;
    }, run);
    if (first) {
      try { recordSession(summary); } catch (error) { console.error('Failed to record daily session', error); }
    }

    setDay(date);
    setSaved(next.saved);
    setLog(next.log);
    setLastPractice(first ? null : attempt);
    setFinishedHere(true);
    setReveal(first && attempt.guess === 'skipped');
    setPractice(false);
  };

  if (!passage) {
    return (
      <div className="quote-stage daily-stage is-complete">
        <div className="passage">
          <p className="daily-label">Daily Passage</p>
          <p className="passage-text">{number < 1 ? 'The first passage arrives December 10.' : 'Today’s passage is unavailable.'}</p>
        </div>
      </div>
    );
  }

  const label = <p className="daily-label">Daily Passage <span>No. {number}</span>{practice && <span>Practice</span>}</p>;
  if (!resultVisible || !run) {
    return (
      <QuoteTyper
        key={`${date}-${practice}`}
        quote={passage.text}
        author={passage.author}
        quoteId={passage.id}
        {...(passage.source ? { source: passage.source } : {})}
        daily={{ label, practice, canGuess: writers.length === 4, onStart: start, onFinish: finish }}
      />
    );
  }

  const authors = new Map(quotes.map(quote => [quote.id, quote.author]));
  return (
    <div className="quote-stage daily-stage is-complete">
      <div className="passage daily-finished-passage" data-size={passage.text.length > 190 ? 'long' : 'display'}>
        {label}
        <p className="passage-text">{passage.text}</p>
        {guessing ? (
          <PassageCredit concealed="Who wrote this?" />
        ) : (
          <div className={reveal ? 'daily-reveal' : undefined}>
            <PassageCredit author={passage.author} {...(passage.source ? { source: passage.source } : {})} />
          </div>
        )}
      </div>
      {guessing ? (
        <section className="result daily-result" aria-label="Guess the writer">
          <div ref={guessButtons} className="daily-guesses">
            {writers.map((writer, i) => (
              <button key={writer} type="button" className="daily-guess" aria-keyshortcuts={String(i + 1)}
                onClick={event => guess(writer, event.currentTarget)}>
                <kbd aria-hidden="true">{i + 1}</kbd>{writer}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="result daily-result" aria-labelledby="daily-result-title">
          <h2 ref={resultHeading} tabIndex={-1} id="daily-result-title" className="sr-only">Daily Passage result</h2>
          <DailyFigures run={run} />
          {run.guess === 'right' && <p className="daily-guess-note">You guessed the writer.</p>}
          {lastPractice && <p className="daily-practice">Practice run, {lastPractice.wpm} wpm, {lastPractice.accuracy}%</p>}
          <div className="daily-actions">
            <DailyShare text={formatDailyShare(number, run)} />
            <button type="button" className="daily-action" onClick={() => setPractice(true)}>Practice again</button>
          </div>
          <div className="daily-next">
            {today > date ? (
              <button type="button" className="daily-action" onClick={() => {
                setDay(today);
                setLog(readDaily());
                setFinishedHere(false);
                setLastPractice(null);
                setReveal(false);
              }}>Start today's passage</button>
            ) : (
              <p>The next passage arrives at midnight<span>, in {timeUntilMidnight(date, now)}.</span></p>
            )}
          </div>
        </section>
      )}
      <div className="sr-only" role="status">
        {!guessing && (run.guess === 'right' ? `You guessed the writer, ${passage.author}.` :
          run.guess === 'wrong' ? `The writer was ${passage.author}.` : '')}
      </div>
      {!saved && <p className="daily-save-note" role="status">Your browser could not save this run.</p>}
      <DailyCalendar today={today} log={log} authors={authors} />
    </div>
  );
}
