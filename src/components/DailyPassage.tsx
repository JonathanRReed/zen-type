import { useEffect, useEffectEvent, useRef, useState } from 'react';
import DailyCalendar from './DailyCalendar';
import DailyShare from './DailyShare';
import PassageCredit from './PassageCredit';
import QuoteTyper from './QuoteTyper';
import { useSettings } from '../hooks/useSettings';
import {
  DAILY_START, dailyDateKey, dailyMidnight, dailyNumber, dailyWriters,
  pickDailyPassage, readDaily, recordDailyFinish, resolveDailyDate, updateDailyPassage, type DailyRun,
} from '../utils/daily';
import { feelAt } from '../utils/feel';
import { markInteractiveReady } from '../utils/interactiveReady';
import type { SessionSummary } from '../utils/storage';
import type { Quote } from '../utils/quotes';
import type { Rhythm } from '../utils/rhythm';

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' });
const TIME_FORMAT = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

const readHash = () => window.location.hash === '#app' ? '' : window.location.hash;

function useToday() {
  const [today, setToday] = useState(() => dailyDateKey());
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const now = new Date();
      const date = dailyDateKey(now);
      setToday(date);
      timer = window.setTimeout(refresh, dailyMidnight(date, 1).getTime() - now.getTime());
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  return { today, setToday };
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
  const { today, setToday } = useToday();
  const [hash, setHash] = useState(readHash);
  useEffect(() => {
    const unmarkReady = markInteractiveReady('typing');
    const navigate = () => {
      setHash(readHash());
      setToday(dailyDateKey());
    };
    window.addEventListener('hashchange', navigate);
    return () => {
      window.removeEventListener('hashchange', navigate);
      unmarkReady();
    };
  }, [setToday]);
  return <DailyEntry key={hash} today={today} hash={hash} quotes={quotes} onFinishDay={setToday} />;
}

function DailyEntry({ today, hash, quotes, onFinishDay }: {
  today: string;
  hash: string;
  quotes: Quote[];
  onFinishDay: (date: string) => void;
}) {
  const { showStats } = useSettings();
  const [log, setLog] = useState(readDaily);
  const [pinnedDate, pinDate] = useState<string>();
  const selected = resolveDailyDate(today, hash, pinnedDate);
  const date = selected.kind === 'passage' ? selected.date : today;
  const number = dailyNumber(date);
  const start = () => pinDate(date);
  const [practice, setPractice] = useState(false);
  const [lastPractice, setLastPractice] = useState<DailyRun | null>(null);
  const [saved, setSaved] = useState(true);
  const [reveal, setReveal] = useState(false);
  const [finishedHere, setFinishedHere] = useState(false);
  const guessButtons = useRef<HTMLDivElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const run = log[date]?.passage;
  const passage = selected.kind === 'passage' ?
    (run && quotes.find(quote => quote.id === run.id)) || pickDailyPassage(quotes, number) : undefined;
  const writers = passage ? dailyWriters(quotes, passage, number) : [];
  const guessing = !!run && run.guess === null && !practice;
  const resultVisible = !!run && !practice;

  useEffect(() => {
    if (guessing) guessButtons.current?.querySelector('button')?.focus();
    else if (finishedHere && resultVisible) resultHeading.current?.focus({ preventScroll: true });
  }, [finishedHere, guessing, resultVisible]);

  const guess = async (writer: string, button: HTMLButtonElement) => {
    if (!passage || !run) return;
    const answer = writer === passage.author ? 'right' : 'wrong';
    let landed = false;
    const next = await updateDailyPassage(date, previous => {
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
    void guess(writer, button);
  });

  useEffect(() => {
    if (!guessing) return;
    const onKey = (event: KeyboardEvent) => onGuessKey(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guessing]);

  const finish = async (summary: SessionSummary, rhythm: Rhythm) => {
    if (!passage) return;
    pinDate(date);
    onFinishDay(dailyDateKey());
    const next = await recordDailyFinish(date, { ...summary, quoteId: passage.id },
      rhythm.words.map(word => word.wpm), writers.length === 4, run);
    setSaved(next.saved);
    setLog(next.log);
    setLastPractice(next.practiceRun);
    setFinishedHere(true);
    setReveal(!next.practiceRun && next.log[date]?.passage?.guess === 'skipped');
    setPractice(false);
  };

  if (!passage) {
    let message = "Today's passage is unavailable.";
    if (selected.kind === 'future') {
      const available = dailyMidnight(selected.date, 0);
      message = `This passage arrives ${DATE_FORMAT.format(available)} at ${TIME_FORMAT.format(available)} local time.`;
    } else if (selected.kind === 'before-launch') {
      message = `The first passage arrives ${DATE_FORMAT.format(dailyMidnight(DAILY_START, 0))}.`;
    } else if (selected.kind === 'invalid') {
      message = 'This passage date is invalid.';
    }
    return (
      <div className="quote-stage daily-stage is-complete">
        <div className="passage">
          <p className="daily-label">Daily Passage</p>
          <p className="passage-text">{message}</p>
          {hash && today >= DAILY_START && <a href="/daily/" className="daily-action" data-astro-reload>Today's passage</a>}
        </div>
      </div>
    );
  }

  const label = (
    <p className="daily-label">
      Daily Passage <span>No. {number}</span>
      {date !== today && <time dateTime={date}>{DATE_FORMAT.format(dailyMidnight(date, 0))}</time>}
      {practice && <span>Practice</span>}
    </p>
  );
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
  const yesterday = dailyDateKey(dailyMidnight(today, -1));
  const tomorrow = dailyMidnight(today, 1);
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
                onClick={event => void guess(writer, event.currentTarget)}>
                <kbd aria-hidden="true">{i + 1}</kbd>{writer}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="result daily-result" aria-labelledby="daily-result-title">
          <h2 ref={resultHeading} tabIndex={-1} id="daily-result-title" className="daily-complete">
            Passage complete
          </h2>
          {showStats && <DailyFigures run={run} />}
          {lastPractice && showStats && <p className="daily-practice">Practice run, {lastPractice.wpm} wpm, {lastPractice.accuracy}%</p>}
          {!saved && <p className="daily-save-note" role="status">This run could not be saved in this browser.</p>}
          <DailyShare key={date} date={date} run={run} />
          <div className="daily-next">
            {today > date ? (
              <a href="/daily/" className="daily-action" data-astro-reload>Today's passage</a>
            ) : (
              <p>A new passage tomorrow. <time dateTime={tomorrow.toISOString()}>{TIME_FORMAT.format(tomorrow)}</time> local time.</p>
            )}
          </div>
          <div className="daily-links">
            <button type="button" className="daily-action" onClick={() => {
              pinDate(date);
              setPractice(true);
            }}>Practice again</button>
            {date === today && yesterday >= DAILY_START && (
              <a href={`#${yesterday}`} className="daily-action" data-astro-reload>Yesterday's passage</a>
            )}
            <a href="/quote/" className="daily-action">Quote Mode</a>
          </div>
        </section>
      )}
      <div className="sr-only" role="status">
        {!guessing && (run.guess === 'right' ? `You guessed the writer, ${passage.author}.` :
          run.guess === 'wrong' ? `The writer was ${passage.author}.` : '')}
      </div>
      {guessing && !saved && <p className="daily-save-note" role="status">This run could not be saved in this browser.</p>}
      <DailyCalendar today={today} log={log} authors={authors} showStats={showStats} />
    </div>
  );
}
