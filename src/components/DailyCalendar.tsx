import { useRef, useState, type KeyboardEvent } from 'react';
import { DAILY_START, dailyDateKey, dailyMidnight, writerGuessLine, type DailyLog } from '../utils/daily';

const DATE_FORMAT = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const DAYS = 56;
const MOVES: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 };

export default function DailyCalendar({ today, log, authors, showStats }: {
  today: string;
  log: DailyLog;
  authors: ReadonlyMap<string, string>;
  showStats: boolean;
}) {
  const [active, setActive] = useState(DAYS - 1);
  const [hovered, setHovered] = useState<number | null>(null);
  const links = useRef<Array<HTMLAnchorElement | null>>([]);
  const days = Array.from({ length: DAYS }, (_, index) => {
    const date = dailyMidnight(today, index - DAYS + 1);
    const key = dailyDateKey(date);
    const run = log[key]?.passage;
    const author = run && run.guess !== null ? authors.get(run.id) : undefined;
    const details = run ? [showStats && `${run.wpm} wpm`, author, run.guess === 'right' && writerGuessLine(run), run.playedLate && 'Played late']
      .filter(Boolean).join(', ') || 'Passage complete' : 'No run';
    return { key, name: DATE_FORMAT.format(date), details, run };
  });
  const selected = days[hovered ?? active]!;

  const move = (event: KeyboardEvent<HTMLAnchorElement>, index: number) => {
    const delta = MOVES[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const next = index + delta;
    links.current[next]?.focus();
  };

  return (
    <section className="daily-calendar" aria-labelledby="daily-calendar-title">
      <h2 id="daily-calendar-title">Last 8 weeks</h2>
      <div className="daily-days" onPointerLeave={() => setHovered(null)}>
        {days.map(({ key, name, details, run }, index) => key < DAILY_START ? (
          <span key={key} className="daily-day" aria-hidden="true" />
        ) : (
          <a
            key={key}
            href={`#${key}`}
            data-astro-reload
            ref={element => { links.current[index] = element; }}
            className="daily-day"
            aria-label={`${name}, ${details}`}
            aria-current={key === today ? 'date' : undefined}
            data-played={run ? '' : undefined}
            data-guessed={run?.guess === 'right' ? '' : undefined}
            tabIndex={active === index ? 0 : -1}
            onFocus={() => { setHovered(null); setActive(index); }}
            onPointerEnter={() => setHovered(index)}
            onKeyDown={event => move(event, index)}
          />
        ))}
      </div>
      <p className="daily-day-detail" aria-hidden="true">
        <time dateTime={selected.key}>{selected.name}</time>
        <span>{selected.details}</span>
      </p>
    </section>
  );
}
