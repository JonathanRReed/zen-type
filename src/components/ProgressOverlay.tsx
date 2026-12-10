import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import { getHistory, getStats, HISTORY_LIMIT } from '../utils/storage';
import { dailyDateKey, readDaily } from '../utils/daily';
import { readKept, type KeptPassage } from '../utils/kept';
import { buildPracticeCalendar, getWritersMet } from '../utils/progress';
import { getCachedQuotes, getFallbackQuotes, loadQuotes } from '../utils/quotes';
import { useSettings } from '../hooks/useSettings';
import { useModal } from '../hooks/useModal';
import { markInteractiveReady } from '../utils/interactiveReady';
import { IconClose } from './icons';

// Progress, built only from what this browser has recorded. Opens from the
// pause menu, the completion card, or Ctrl/Cmd+P. When the stats bar is
// hidden the view goes quiet: days and words, no speeds.

const formatDuration = (sec: number): string => {
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  return `${m}m`;
};

const relativeDay = (iso: string): string => {
  const d = new Date(iso);
  const today = dailyDateKey();
  const key = dailyDateKey(d);
  if (key === today) return 'Today';
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === dailyDateKey(y)) return 'Yesterday';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

type PracticeCalendar = ReturnType<typeof buildPracticeCalendar>;
type PracticeDay = PracticeCalendar['weeks'][number][number];
type WritersMet = ReturnType<typeof getWritersMet>;

function dayDescription(day: PracticeDay): string {
  return [
    day.key,
    day.count ? `${day.count} ${day.count === 1 ? 'session' : 'sessions'}, ${day.words} ${day.words === 1 ? 'word' : 'words'}` : '',
    day.passage ? 'Daily Passage completed' : '',
    day.prompt ? 'Prompt of the day completed' : '',
  ].filter(Boolean).join(', ');
}

function Calendar({ calendar }: { calendar: PracticeCalendar }) {
  const days = calendar.weeks.flat();
  const maxWords = Math.max(1, ...days.map(day => day.words));
  const activeDays = days.filter(day => day.count > 0 || day.passage || day.prompt);

  return (
    <section className="settings-group" aria-labelledby="progress-calendar-title">
      <h3 id="progress-calendar-title">Last sixteen weeks</h3>
      <div className="progress-grid" role="img" aria-label="Practice calendar" aria-describedby="progress-calendar-dates">
        <div className="progress-months">
          {calendar.monthLabels.map(month => (
            <span key={month.index} style={{ gridColumnStart: month.index + 1 }}>{month.label}</span>
          ))}
        </div>
        <div className="progress-weeks">
          {calendar.weeks.map((week, index) => (
            <div key={index} className="progress-week">
              {week.map(day => {
                const level = day.count === 0 ? 0 : Math.min(4, 1 + Math.floor((day.words / maxWords) * 3.99));
                return (
                  <span key={day.key} className={`progress-cell level-${level}${day.future ? ' is-future' : ''}`} title={dayDescription(day)}>
                    {day.passage && <span className="progress-mark is-passage" />}
                    {day.prompt && <span className="progress-mark is-prompt" />}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <p id="progress-calendar-dates" hidden>
        {activeDays.length ? activeDays.map(dayDescription).join('. ') : 'No practice in the last sixteen weeks.'}
      </p>
      <p className="progress-legend">
        <span><span className="progress-mark is-passage" aria-hidden="true" /> Daily Passage completed</span>
        <span><span className="progress-mark is-prompt" aria-hidden="true" /> Prompt of the day completed</span>
      </p>
    </section>
  );
}

function ShelfDate({ date }: { date: Date }) {
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
    </time>
  );
}

function WriterList({ writers }: { writers: WritersMet }) {
  return (
    <ul className="progress-shelf">
      {writers.map(({ author, count, firstMet }) => (
        <li key={author}>
          <span>{author}</span>
          <span className="progress-shelf-meta">
            {count} {count === 1 ? 'passage' : 'passages'}, first met <ShelfDate date={new Date(firstMet)} />
          </span>
        </li>
      ))}
    </ul>
  );
}

const WRITERS_SHOWN = 12;
let progressWritersExpanded = false;

function WritersShelf({ writers }: { writers: WritersMet }) {
  if (writers.length === 0) return null;
  return (
    <section className="settings-group" aria-labelledby="progress-writers-title">
      <h3 id="progress-writers-title">Writers you have met</h3>
      <WriterList writers={writers.slice(0, WRITERS_SHOWN)} />
      {writers.length > WRITERS_SHOWN && (
        <details open={progressWritersExpanded} onToggle={event => { progressWritersExpanded = event.currentTarget.open; }}>
          <summary className="progress-more" tabIndex={0}>and {writers.length - WRITERS_SHOWN} more</summary>
          <WriterList writers={writers.slice(WRITERS_SHOWN)} />
        </details>
      )}
    </section>
  );
}

function KeptShelf({ kept }: { kept: KeptPassage[] }) {
  return (
    <section className="settings-group" aria-labelledby="progress-kept-title">
      <h3 id="progress-kept-title">Kept</h3>
      {kept.length ? (
        <ul className="progress-shelf progress-kept">
          {kept.map(({ text, author, keptAt }, index) => (
            <li key={index}>
              <span>{text.trim().split(/\r\n|\r|\n/, 1)[0]}</span>
              {(author || keptAt !== undefined) && (
                <span className="progress-shelf-meta">
                  {author}{author && keptAt !== undefined && ', '}
                  {keptAt !== undefined && <ShelfDate date={new Date(keptAt)} />}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="progress-kept-empty">You can keep a passage from the result screen.</p>}
    </section>
  );
}

function Sparkline({ values, best }: { values: number[]; best?: number }) {
  if (values.length < 2) return null;
  const w = 320;
  const h = 72;
  const pad = 6;
  const max = Math.max(...values, best ?? 0, 1);
  const min = Math.min(...values);
  const range = Math.max(1, max - min);
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / range) * (h - pad * 2);
    return [x, y] as const;
  });
  const path = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${path} L${pts[pts.length - 1]![0].toFixed(1)},${h} L${pts[0]![0].toFixed(1)},${h} Z`;
  const last = pts[pts.length - 1]!;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="sparkline" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--theme-accent)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--theme-accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#spark-fill)" />
      <path d={path} fill="none" stroke="var(--theme-accent)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="3" fill="var(--theme-accent)" />
    </svg>
  );
}

let progressScroll = 0;

const ProgressBody: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const settings = useSettings();
  const quiet = !settings.showStats;
  const cardRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const [tick, setTick] = useState(0);
  const [catalog, setCatalog] = useState(getCachedQuotes);

  useEffect(() => {
    const refresh = () => setTick(t => t + 1);
    window.addEventListener('sessionRecorded', refresh);
    return () => window.removeEventListener('sessionRecorded', refresh);
  }, []);

  const data = useMemo(() => {
    void tick;
    const history = getHistory();
    const stats = getStats();
    const quoteSessions = history.filter(r => r.mode === 'quote' && r.wpm !== undefined);
    const zen = history.filter(r => r.mode === 'zen');
    const recentQuotes = quoteSessions.slice(-30);
    const recentAccuracy = recentQuotes.map(r => r.accuracy ?? 100);
    const avgAccuracy = recentAccuracy.length ? Math.round(recentAccuracy.reduce((a, b) => a + b, 0) / recentAccuracy.length) : null;
    const avgWpm = recentQuotes.length ? Math.round(recentQuotes.reduce((a, b) => a + (b.wpm ?? 0), 0) / recentQuotes.length) : null;
    const totalTime = history.reduce((a, r) => a + r.timeSec, 0);
    const quotes = [...getFallbackQuotes(), ...(catalog ?? [])];
    return {
      history,
      stats,
      zen,
      recentQuotes,
      avgAccuracy,
      avgWpm,
      totalTime,
      calendar: buildPracticeCalendar(history, readDaily()),
      kept: readKept(quotes),
      writers: getWritersMet(history, quotes),
      recent: history.slice(-8).reverse(),
    };
  }, [tick, catalog]);

  useEffect(() => {
    if (catalog) return;
    let active = true;
    void loadQuotes().then(quotes => { if (active) setCatalog(quotes); });
    return () => { active = false; };
  }, [catalog]);

  const close = useCallback(() => {
    if (cardRef.current) progressScroll = cardRef.current.scrollTop;
    onClose();
  }, [onClose]);

  useModal(backdropRef, close);
  useLayoutEffect(() => {
    const card = cardRef.current;
    card?.focus({ preventScroll: true });
    if (card) card.scrollTop = progressScroll;
  }, []);

  const { daysPracticed, consecutiveDays } = data.calendar;
  const untouched = daysPracticed === 0 && data.history.length === 0 && data.kept.length === 0;

  return (
    <div
      ref={backdropRef}
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="progress-title"
      onKeyDownCapture={event => {
        // The sheet can receive focus before useModal attaches its listener.
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <div className="overlay-dismiss" aria-hidden="true" onClick={close} />
      <div
        ref={cardRef}
        tabIndex={-1}
        className="overlay-card sheet sheet-lg progress-sheet"
        onScroll={event => { progressScroll = event.currentTarget.scrollTop; }}
      >
        <div className="sheet-head">
          <h2 id="progress-title" className="sheet-title">Progress</h2>
          <button type="button" className="sheet-close" onClick={close} aria-label="Close progress">
            <IconClose />
          </button>
        </div>

        {untouched ? (
          <>
            <p className="sheet-lede">Finish a quote or write something in Zen. Your practice days and the writers you meet show up here.</p>
            <button type="button" className="btn btn-primary progress-start" onClick={close}>Start typing</button>
          </>
        ) : (
          <>
            <div className="progress-overview">
              <div>
                <p className="progress-practice">
                  <strong>{daysPracticed.toLocaleString()}</strong> {daysPracticed === 1 ? 'day practiced' : 'days practiced'}
                </p>
                {consecutiveDays >= 2 && <p className="progress-consecutive">{consecutiveDays} days in a row</p>}
              </div>
              {data.history.length > 0 && (
                <dl className="progress-totals">
                  <div>
                    <dt>Lifetime words</dt>
                    <dd>{data.stats.totalWords.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Time in history</dt>
                    <dd>{formatDuration(data.totalTime)}</dd>
                  </div>
                </dl>
              )}
            </div>

            {daysPracticed > 0 && <Calendar calendar={data.calendar} />}
            <WritersShelf writers={data.writers} />
            <KeptShelf kept={data.kept} />

            {data.history.length > 0 && (
              <>
                {!quiet && data.recentQuotes.length >= 2 && (
                  <section className="settings-group" aria-label="Speed">
                    <div className="progress-head">
                      <h3>Words a minute, last {data.recentQuotes.length} quotes</h3>
                      <span>
                        best {data.stats.bestWpm}
                        {data.avgWpm !== null && <>, average {data.avgWpm}</>}
                        {data.avgAccuracy !== null && <>, accuracy {data.avgAccuracy}%</>}
                      </span>
                    </div>
                    <Sparkline values={data.recentQuotes.map(r => r.wpm ?? 0)} best={data.stats.bestWpm} />
                  </section>
                )}

                {data.zen.length > 0 && (
                  <section className="settings-group" aria-label="Zen sessions">
                    <h3>Zen mode</h3>
                    <p className="sheet-prose">
                      {data.zen.length} session{data.zen.length === 1 ? '' : 's'}, {data.zen.reduce((a, r) => a + r.words, 0).toLocaleString()} words written,
                      {' '}{formatDuration(data.zen.reduce((a, r) => a + r.timeSec, 0))} at the page.
                    </p>
                  </section>
                )}

                <section className="settings-group" aria-label="Recent sessions">
                  <h3>Recent</h3>
                  <ul className="progress-recent">
                    {data.recent.map(r => (
                      <li key={r.id}>
                        <span className="progress-recent-day">{relativeDay(r.date)}</span>
                        <span className="progress-recent-what">{r.mode === 'quote' ? 'Quote' : 'Zen'}, {formatDuration(r.timeSec)}</span>
                        <span className="progress-recent-score">
                          {r.mode === 'quote' && !quiet && r.wpm !== undefined
                            ? `${r.wpm} wpm${r.accuracy !== undefined ? `, ${r.accuracy}%` : ''}`
                            : `${r.words} words`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>

                <p className="sheet-meta progress-limit">
                  This browser keeps the latest {HISTORY_LIMIT} sessions. You can make a backup in Settings.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

const ProgressOverlay: React.FC = () => {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent('focusTyping'));
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      setOpen(prev => (typeof detail === 'boolean' ? detail : !prev));
    };
    window.addEventListener('toggleProgress', handler as EventListener);
    const releaseReady = markInteractiveReady('progress');
    return () => {
      releaseReady();
      window.removeEventListener('toggleProgress', handler as EventListener);
    };
  }, []);

  if (!open) return null;
  return <ProgressBody onClose={close} />;
};

export default ProgressOverlay;
