import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import AnimatedNumber from './AnimatedNumber';
import { motionAllowed } from '../utils/motion';
import { mistakesSentence } from '../utils/typingEngine';
import { SHARE_CARD_TIMEOUT_MS } from '../utils/shareCard';
import type { Rhythm } from '../utils/rhythm';
import { dailyDateKey, dailyNumber, readDaily } from '../utils/daily';
import { getKeptPassages, toggleKeptPassage } from '../utils/storage';

export interface QuoteCompletion {
  streak: number;
  personalBest: boolean;
  rhythm: Rhythm;
  averageWpm: number | null;
  passageNumber: number;
  firstClean: boolean;
  previousSeconds: number | null;
  raced: boolean;
}

interface QuoteResultProps {
  wpm: number;
  accuracy: number;
  seconds: number;
  /** "2 wrong keys, 1 early space", or empty for a clean run. */
  mistakes: string;
  completion: QuoteCompletion;
  showStats: boolean;
  hidden: boolean;
  quoteId: string | undefined;
  showAudioHint: boolean;
  autoAdvance: boolean;
  autoAdvanceDelayMs: number;
  onDismissAudioHint: () => void;
  onNext: () => void;
  onAutoNext: () => void;
  onAgain: () => void;
  onRace: () => void;
  onDrill: (index: number, trigger: SVGGElement) => void;
  onSave: (signal: AbortSignal) => Promise<void>;
  onProgress: () => void;
  onToggleAutoAdvance: () => void;
}

const formatClock = (seconds: number): string => {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function dailyAvailable(): boolean {
  const key = dailyDateKey();
  return dailyNumber(key) >= 1 && !readDaily()[key]?.passage;
}

function subscribeDaily(notify: () => void): () => void {
  window.addEventListener('storage', notify);
  window.addEventListener('sessionRecorded', notify);
  const timer = window.setInterval(notify, 60_000);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener('sessionRecorded', notify);
    window.clearInterval(timer);
  };
}

const PASSAGE_MILESTONES = new Set([1, 10, 25, 50, 100, 250, 500]);

function observation({ completion, wpm }: QuoteResultProps): string {
  const { rhythm, averageWpm, passageNumber, firstClean } = completion;
  const milestone = PASSAGE_MILESTONES.has(passageNumber)
    ? `your ${passageNumber === 1 ? 'first' : `${passageNumber}th`} passage`
    : '';
  const delta = averageWpm === null || wpm <= 0 ? null : Math.round(wpm - averageWpm);
  const sentences: string[] = [];
  if (firstClean) {
    sentences.push(milestone && passageNumber !== 1
      ? `This was ${milestone} and your first clean run.`
      : 'This was your first clean passage.');
  } else if (milestone) {
    sentences.push(`That was ${milestone}.`);
  }
  if (rhythm.slowest) sentences.push(`Your slowest word was “${rhythm.slowest.word}”.`);
  if (delta !== null) {
    sentences.push(delta === 0
      ? 'You matched your recent average.'
      : `You were ${Math.abs(delta)} wpm ${delta > 0 ? 'above' : 'below'} your recent average.`);
  }
  return sentences.join(' ');
}

function RhythmStrip({ rhythm, onDrill }: { rhythm: Rhythm; onDrill: QuoteResultProps['onDrill'] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [tabStop, setTabStop] = useState(() => Math.max(0, rhythm.words.findIndex(word => word.missed || word === rhythm.slowest)));
  const pointRefs = useRef<Array<SVGGElement | null>>([]);
  const { words, fastest, slowest } = rhythm;
  if (!words.length) return null;

  const top = fastest?.wpm ?? 0;
  const bottom = words.reduce((min, word) => word.wpm === null ? min : Math.min(min, word.wpm), top);
  const step = 600 / words.length;
  const points = words.map((word, index) => {
    const x = (index + 0.5) * step;
    const y = word.wpm === null || top === bottom ? 14 : 23 - 18 * (word.wpm - bottom) / (top - bottom);
    return { ...word, x, y, canDrill: word.missed || word === slowest };
  });
  const active = points[hovered ?? focused ?? -1];
  const summary = [
    fastest && `Fastest on "${fastest.word}"`,
    slowest && slowest !== fastest && `slowest on "${slowest.word}"`,
  ].filter(Boolean).join(', ');
  const label = (point: typeof points[number]) => {
    const word = point.canDrill ? `Try the phrase around "${point.word}"` : point.word;
    return `${word}, ${point.wpm === null ? 'speed unavailable' : `${point.wpm} wpm`}${point.missed ? ', missed here' : ''}`;
  };
  const moveFocus = (event: React.KeyboardEvent<SVGGElement>, index: number) => {
    const next = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      Home: 0,
      End: points.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    pointRefs.current[Math.max(0, Math.min(points.length - 1, next))]?.focus();
  };

  return (
    <div className="result-rhythm">
      {active && (
        <span className="result-rhythm-detail" aria-hidden="true">
          {active.word}{active.wpm === null ? ' · Speed unavailable' : ` · ${active.wpm} wpm`}
          {active.canDrill && ' · Try phrase'}
        </span>
      )}
      <svg viewBox="0 0 600 28" preserveAspectRatio="none" role="group"
        aria-label={summary ? `Typing rhythm. ${summary}.` : 'Typing rhythm. Word speeds unavailable.'}>
        <path className="result-rhythm-line"
          d={points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')} />
        {points.map((point, index) => (
          <g key={index} className="result-rhythm-point" role={point.canDrill ? 'button' : 'img'} aria-label={label(point)}
            tabIndex={index === tabStop ? 0 : -1}
            ref={el => { pointRefs.current[index] = el; }}
            onFocus={() => { setTabStop(index); setFocused(index); }}
            onBlur={() => setFocused(null)}
            onKeyDown={event => {
              if (point.canDrill && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                if (!event.repeat) onDrill(index, event.currentTarget);
                return;
              }
              moveFocus(event, index);
            }}
            onClick={point.canDrill ? event => onDrill(index, event.currentTarget) : undefined}
            onPointerEnter={() => setHovered(index)}
            onPointerLeave={() => setHovered(null)}>
            {point.missed && <line className="result-rhythm-miss" x1={point.x} x2={point.x} y1={point.y - 3} y2={point.y + 3} />}
            <line className="result-rhythm-dot" x1={point.x} x2={point.x} y1={point.y} y2={point.y} />
            <rect x={index * step} y="0" width={step} height="28" fill="transparent" />
          </g>
        ))}
      </svg>
    </div>
  );
}

const SAVE_LABELS = {
  ready: 'Save as image',
  saving: 'Saving…',
  saved: 'Saved',
  error: "Couldn't save",
};

function KeepPassage({ id }: { id: string }) {
  const [kept, setKept] = useState(() => getKeptPassages().includes(id));
  const [feedback, setFeedback] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const sync = () => setKept(getKeptPassages().includes(id));
    window.addEventListener('storage', sync);
    window.addEventListener('sessionRecorded', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('sessionRecorded', sync);
      window.clearTimeout(timer.current);
    };
  }, [id]);

  const toggle = () => {
    const next = toggleKeptPassage(id);
    window.clearTimeout(timer.current);
    if (next === null) {
      setFeedback("Couldn't save");
      return;
    }
    setKept(next);
    setFeedback(next ? '' : 'Removed');
    if (!next) timer.current = window.setTimeout(() => setFeedback(''), 1600);
  };

  return (
    <>
      <button type="button" className="btn result-keep" aria-pressed={kept} onClick={toggle}>
        {feedback || (kept ? 'Kept' : 'Keep')}
        {kept && (
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="m3 8 3 3 7-7" />
          </svg>
        )}
      </button>
      <span role="status" className="sr-only">{feedback || (kept ? 'Kept' : '')}</span>
    </>
  );
}

const QuoteResult: React.FC<QuoteResultProps> = (props) => {
  const { autoAdvance, autoAdvanceDelayMs: delay, onAutoNext, completion, seconds } = props;
  const [cancelled, setCancelled] = useState(false);
  const [saveState, setSaveState] = useState<keyof typeof SAVE_LABELS>('ready');
  const advanceTimer = useRef<number | undefined>(undefined);
  const remaining = useRef<HTMLSpanElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const saveRequest = useRef<AbortController | null>(null);
  const countingDown = autoAdvance && !cancelled;
  const sectionRef = useRef<HTMLElement>(null);

  // On a short screen the figures land below the fold. The page brings them up,
  // as far as it can without losing the top of the result.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const box = section.getBoundingClientRect();
    // The footer stays on larger screens and would cover the last row.
    const footer = window.innerWidth <= 760 || window.innerHeight <= 620 ? 12 : 56;
    const by = Math.min(box.bottom - window.innerHeight + footer, box.top - 72);
    if (by > 0) section.closest('.quote-stage')?.scrollBy?.({ top: by, behavior: motionAllowed() ? 'smooth' : 'auto' });
  }, []);

  const cancelAdvance = useCallback(() => {
    window.clearTimeout(advanceTimer.current);
    setCancelled(true);
  }, []);

  useLayoutEffect(() => {
    if (!countingDown) return;
    const deadline = Date.now() + delay;
    const tick = () => {
      const left = deadline - Date.now();
      if (left <= 0) {
        onAutoNext();
        return;
      }
      if (remaining.current) remaining.current.textContent = `${Math.ceil(left / 1000)} s`;
      advanceTimer.current = window.setTimeout(tick, left % 1000 || 1000);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter') cancelAdvance();
    };
    advanceTimer.current = window.setTimeout(tick, delay % 1000 || Math.min(delay, 1000));
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(advanceTimer.current);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [cancelAdvance, countingDown, delay, onAutoNext]);

  useEffect(() => () => {
    window.clearTimeout(saveTimer.current);
    saveRequest.current?.abort();
  }, []);

  const save = async () => {
    if (saveRequest.current) return;
    window.clearTimeout(saveTimer.current);
    const controller = new AbortController();
    saveRequest.current = controller;
    setSaveState('saving');
    saveTimer.current = window.setTimeout(() => {
      controller.abort();
      saveRequest.current = null;
      setSaveState('error');
    }, SHARE_CARD_TIMEOUT_MS);
    try {
      await props.onSave(controller.signal);
      if (controller.signal.aborted) return;
      window.clearTimeout(saveTimer.current);
      setSaveState('saved');
      saveTimer.current = window.setTimeout(() => setSaveState('ready'), 1600);
    } catch {
      if (controller.signal.aborted) return;
      window.clearTimeout(saveTimer.current);
      setSaveState('error');
    } finally {
      if (saveRequest.current === controller) saveRequest.current = null;
    }
  };

  const onHover = (event: React.PointerEvent<HTMLElement>) => {
    if (countingDown && (event.pointerType === 'mouse' || (event.pointerType === 'pen' && event.buttons === 0))) {
      cancelAdvance();
    }
  };

  const showDaily = useSyncExternalStore(subscribeDaily, dailyAvailable, () => false);
  const noticed = observation(props);
  const difference = completion.previousSeconds === null ? null : Math.round((completion.previousSeconds - seconds) * 10) / 10;
  const previous = completion.raced ? 'your last run' : 'your last time on this passage';
  const comparison = difference === null ? '' : difference === 0
    ? `You matched ${previous}.`
    : `${Math.abs(difference).toFixed(1)} s ${difference > 0 ? (completion.raced ? 'faster' : 'quicker') : 'slower'} than ${previous}.`;
  const details = (
    <>
      <dl className="result-figures">
        <div>
          <dt>Words a minute</dt>
          <dd><AnimatedNumber value={props.wpm} /></dd>
        </div>
        <div>
          <dt>Accuracy</dt>
          <dd><AnimatedNumber value={props.accuracy} /><small>%</small></dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{formatClock(seconds)}</dd>
        </div>
      </dl>
      <RhythmStrip rhythm={completion.rhythm} onDrill={props.onDrill} />
      <p className="result-note">
        <span>{mistakesSentence(props.mistakes)}</span>
        {noticed && <> {noticed}</>}
        {comparison && <> {comparison}</>}
        {completion.personalBest && <em> Your fastest yet.</em>}
        {completion.streak > 1 && <em> Day {completion.streak} in a row.</em>}
      </p>
      {props.showAudioHint && (
        <p className="result-hint">
          {window.matchMedia?.('(pointer: coarse)').matches
            ? 'Sound is available from the speaker button at the top.'
            : 'Sound is available. Press Ctrl+M or the speaker button.'}{' '}
          <button type="button" className="link-button" onClick={props.onDismissAudioHint}>Got it</button>
        </p>
      )}
    </>
  );

  return (
    <section ref={sectionRef} className={`result${props.showStats ? '' : ' result-quiet-finish'}`} aria-label="Result" hidden={props.hidden}
      onPointerEnter={onHover} onPointerMove={onHover} onFocusCapture={cancelAdvance} onClickCapture={cancelAdvance}>
      {props.showStats && details}
      <div className="result-actions">
        <div className="result-action-row">
          <button type="button" className="btn btn-primary result-next" onClick={props.onNext}>
            {countingDown && delay > 0 && (
              <span key={delay} className="result-next-fill" aria-hidden="true" style={{ animationDuration: `${delay}ms` }} />
            )}
            <span>Next quote</span>
            <kbd aria-hidden="true" className={countingDown && delay > 0 ? 'result-next-key is-counting' : 'result-next-key'}>Enter</kbd>
            {countingDown && delay > 0 && <span ref={remaining} className="result-seconds">{Math.ceil(delay / 1000)} s</span>}
          </button>
          <button type="button" className="btn" onClick={props.onAgain}>Type again</button>
          <button type="button" className="btn result-quiet" onClick={props.onRace}>Race last run</button>
        </div>
        <div className="result-action-row result-more">
          {props.quoteId && <KeepPassage key={props.quoteId} id={props.quoteId} />}
          <button type="button" className="btn result-save" aria-disabled={saveState === 'saving'} onClick={() => void save()}>
            {SAVE_LABELS[saveState]}
            {saveState === 'saved' && (
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="m3 8 3 3 7-7" />
              </svg>
            )}
          </button>
          <span role="status" className="sr-only">{saveState === 'ready' ? '' : SAVE_LABELS[saveState]}</span>
          <button type="button" className="btn" onClick={props.onProgress}>Progress</button>
          {showDaily && (
            <a className="result-daily-link" href="/daily/">Today's passage</a>
          )}
          <button type="button" className="btn btn-toggle" aria-pressed={autoAdvance} onClick={props.onToggleAutoAdvance}>
            Auto-advance
          </button>
        </div>
      </div>
      {!props.showStats && (
        <details className="result-details">
          <summary>Details</summary>
          {details}
        </details>
      )}
    </section>
  );
};

export default QuoteResult;
