import { useEffect, useEffectEvent, useRef, useState } from 'react';
import DailyCalendar from './DailyCalendar';
import DailyShare from './DailyShare';
import PassageCredit from './PassageCredit';
import QuoteTyper from './QuoteTyper';
import { writerClues } from '../data/writers';
import { useSettings } from '../hooks/useSettings';
import {
  DAILY_START, dailyDateKey, dailyMidnight, dailyNumber, dailySlowest, dailyWriters,
  clearDailyCheckpoint, pickDailyBlank, pickDailyPassage, readDaily, readDailyCheckpoint,
  recordDailyFinish, resolveDailyDate, saveDailyCheckpoint, updateDailyPassage, type DailyRun,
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
  const [resume, setResume] = useState(() => {
    const entry = resolveDailyDate(today, hash);
    if (entry.kind !== 'passage') return;
    const passage = pickDailyPassage(quotes, dailyNumber(entry.date));
    const checkpoint = passage && readDailyCheckpoint(entry.date, passage);
    return checkpoint && (!!log[entry.date]?.passage === checkpoint.practice) ? checkpoint : undefined;
  });
  const [pinnedDate, pinDate] = useState(resume?.date);
  const selected = resolveDailyDate(today, hash, pinnedDate);
  const date = selected.kind === 'passage' ? selected.date : today;
  const number = dailyNumber(date);
  const start = () => pinDate(date);
  const [practice, setPractice] = useState(resume?.practice ?? false);
  const [plainDate, setPlainDate] = useState(resume?.plain ? resume.date : undefined);
  const [lastPractice, setLastPractice] = useState<DailyRun | null>(null);
  const [saved, setSaved] = useState(true);
  const [reveal, setReveal] = useState(false);
  const [finishedHere, setFinishedHere] = useState(false);
  const guessButtons = useRef<HTMLDivElement>(null);
  const guessPending = useRef(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const run = log[date]?.passage;
  const passage = selected.kind === 'passage' ?
    (run && quotes.find(quote => quote.id === run.id)) || pickDailyPassage(quotes, number) : undefined;
  const writers = passage ? dailyWriters(quotes, passage, number) : [];
  const scheduledBlank = passage && pickDailyBlank(date, passage);
  const blank = practice || plainDate === date ? undefined : scheduledBlank;
  const guessing = !!run && run.guess === null && !practice;
  const resultVisible = !!run && !practice;
  const missed = run?.misses?.length ?? 0;
  const remaining = 3 - missed;
  const clues = passage ? writerClues[passage.author]?.slice(0, missed) : undefined;

  useEffect(() => {
    if (guessing) guessButtons.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    else if (finishedHere && resultVisible) resultHeading.current?.focus({ preventScroll: true });
  }, [finishedHere, guessing, missed, resultVisible]);

  const guess = async (writer: string, button: HTMLButtonElement) => {
    if (!passage || !run || guessPending.current) return;
    guessPending.current = true;
    try {
      const correct = writer === passage.author;
      let landed = false;
      const next = await updateDailyPassage(date, previous => {
        const initial = previous ?? run;
        const misses = initial.misses ?? [];
        if (initial.guess !== null || misses.includes(writer)) return initial;
        const tries = misses.length + 1;
        landed = true;
        if (correct) return { ...initial, guess: 'right', tries };
        return { ...initial, misses: [...misses, writer], guess: tries >= 3 ? 'wrong' : null, tries };
      }, saved ? undefined : run);
      const revealed = next.log[date]?.passage?.guess != null;
      if (landed && revealed) feelAt(correct ? 'best' : 'finish', button);
      setFinishedHere(true);
      setReveal(landed && revealed);
      setSaved(next.saved);
      setLog(next.log);
    } finally {
      guessPending.current = false;
    }
  };

  const onGuessKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector('[aria-modal="true"], [role="menu"]')) return;
    if (!/^[1-4]$/u.test(event.key)) return;
    const index = Number(event.key) - 1;
    const button = guessButtons.current?.querySelectorAll('button')[index];
    const writer = writers[index];
    if (!button || !writer || button.disabled) return;
    event.preventDefault();
    void guess(writer, button);
  });

  useEffect(() => {
    if (!guessing) return;
    const onKey = (event: KeyboardEvent) => onGuessKey(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guessing]);

  const finish = async (summary: SessionSummary, rhythm: Rhythm, blankWord?: string) => {
    if (!passage) return;
    pinDate(date);
    onFinishDay(dailyDateKey());
    const next = await recordDailyFinish(
      date,
      { ...summary, quoteId: passage.id },
      rhythm.words.map((word, index) => index === blank?.index ? null : word.wpm),
      writers.length === 4,
      {
        ...(run && !saved ? { unsaved: run } : {}),
        ...(blank && blankWord ? { blank: { word: blankWord, found: blankWord.toLowerCase() === blank.word } } : {}),
      },
    );
    clearDailyCheckpoint(date);
    setResume(undefined);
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
      {!resultVisible && blank && <span>Thursday · one word is missing</span>}
    </p>
  );
  const calendar = (today > DAILY_START || resultVisible) && (
    <DailyCalendar today={today} log={log} authors={new Map(quotes.map(quote => [quote.id, quote.author]))} showStats={showStats} />
  );
  if (!resultVisible || !run) {
    return (
      <QuoteTyper
        key={`${date}-${practice}-${!!blank}`}
        quote={passage.text}
        author={passage.author}
        quoteId={passage.id}
        {...(passage.source ? { source: passage.source } : {})}
        daily={{
          label, practice, canGuess: writers.length === 4, onStart: start, onFinish: finish,
          ...(blank ? { blank } : {}),
          ...(resume ? { resume } : {}),
          ...(!practice && calendar && { archive: <details className="daily-archive">
            <summary className="daily-action">Passage archive</summary>
            {calendar}
          </details> }),
          onLeave: checkpoint => saveDailyCheckpoint(date, passage.id, plainDate === date, practice, checkpoint),
          onTypePlain: () => setPlainDate(date),
        }}
      />
    );
  }

  const yesterday = dailyDateKey(dailyMidnight(today, -1));
  const tomorrow = dailyMidnight(today, 1);
  const slowest = dailySlowest(run);
  const words = slowest ? passage.text.match(/\S+/gu) : undefined;
  const slowestWord = slowest && words?.length === slowest.total ? words[slowest.word - 1] : undefined;
  return (
    <div className="quote-stage daily-stage is-complete">
      <div className="passage daily-finished-passage" data-size={passage.text.length > 190 ? 'long' : 'display'}>
        {label}
        <p className="passage-text">{passage.text}</p>
        {guessing ? (
          <PassageCredit concealed={`Who wrote this? ${remaining} ${remaining === 1 ? 'guess' : 'guesses'} left.`} />
        ) : (
          <div className={reveal ? 'daily-reveal' : undefined}>
            <PassageCredit author={passage.author} {...(passage.source ? { source: passage.source } : {})} />
            {reveal && run.guess === 'right' && <p className="daily-result-note">You guessed the writer.</p>}
          </div>
        )}
        {!!clues?.length && (
          <ul className="daily-clues">
            {clues.map(clue => <li key={clue}>{clue}</li>)}
          </ul>
        )}
      </div>
      {guessing ? (
        <section className="result daily-result" aria-label="Guess the writer">
          <div ref={guessButtons} className="daily-guesses">
            {writers.map((writer, i) => (
              <button key={writer} type="button" className="daily-guess" aria-keyshortcuts={String(i + 1)}
                disabled={run.misses?.includes(writer)}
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
          {slowestWord && <p className="daily-result-note">You slowed down at <em>{slowestWord.replace(/[.,;:!?]+$/u, '')}</em>.</p>}
          {run.blank && scheduledBlank && (
            <p className="daily-result-note">
              {run.blank.found ? "You found the writer's word." : (
                <>You wrote <em>{run.blank.word}</em>. The writer used <em>{scheduledBlank.word}</em>.</>
              )}
            </p>
          )}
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
        {guessing && clues?.at(-1)}
      </div>
      {guessing && !saved && <p className="daily-save-note" role="status">This run could not be saved in this browser.</p>}
      {calendar}
    </div>
  );
}
