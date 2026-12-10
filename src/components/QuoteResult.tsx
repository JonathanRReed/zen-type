import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import AnimatedNumber from './AnimatedNumber';
import { mistakesSentence } from '../utils/typingEngine';
import { SHARE_CARD_TIMEOUT_MS } from '../utils/shareCard';
import type { Rhythm } from '../utils/rhythm';
import { dailyDateKey, dailyNumber, readDaily } from '../utils/daily';

export interface QuoteCompletion {
  streak: number;
  personalBest: boolean;
  rhythm: Rhythm;
  averageWpm: number | null;
  passageNumber: number;
  firstClean: boolean;
  previousSeconds: number | null;
}

interface QuoteResultProps {
  wpm: number;
  accuracy: number;
  seconds: number;
  /** "2 wrong keys, 1 early space", or empty for a clean run. */
  mistakes: string;
  completion: QuoteCompletion;
  showAudioHint: boolean;
  autoAdvance: boolean;
  autoAdvanceDelayMs: number;
  onDismissAudioHint: () => void;
  onNext: () => void;
  onAutoNext: () => void;
  onAgain: () => void;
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
  const comparison = delta === null ? '' : delta === 0
    ? 'you matched your recent average'
    : `you were ${Math.abs(delta)} wpm ${delta > 0 ? 'above' : 'below'} your recent average`;
  const slowest = rhythm.slowest ? `your slowest word was “${rhythm.slowest.word}”` : '';
  const details = [slowest, comparison].filter(Boolean).join(', and ');

  if (firstClean) {
    const first = milestone && passageNumber !== 1
      ? `This was ${milestone} and your first clean run`
      : 'This was your first clean passage';
    return details ? `${first}, and ${details}.` : `${first}.`;
  }
  if (!details) return milestone ? `You finished ${milestone}.` : '';
  if (milestone) return `On ${milestone}, ${details}.`;
  return details[0]!.toUpperCase() + details.slice(1) + '.';
}

function RhythmStrip({ rhythm }: { rhythm: Rhythm }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const [tabStop, setTabStop] = useState(0);
  const pointRefs = useRef<Array<SVGGElement | null>>([]);
  const { words, fastest, slowest } = rhythm;
  if (!words.length) return null;

  const top = fastest?.wpm ?? 0;
  const bottom = words.reduce((min, word) => word.wpm === null ? min : Math.min(min, word.wpm), top);
  const step = 600 / words.length;
  const points = words.map((word, index) => {
    const x = (index + 0.5) * step;
    const y = word.wpm === null || top === bottom ? 14 : 23 - 18 * (word.wpm - bottom) / (top - bottom);
    return { ...word, x, y };
  });
  const active = points[hovered ?? focused ?? -1];
  const summary = [
    fastest && `Fastest on "${fastest.word}"`,
    slowest && slowest !== fastest && `slowest on "${slowest.word}"`,
  ].filter(Boolean).join(', ');
  const label = (word: Rhythm['words'][number]) =>
    `${word.word}, ${word.wpm === null ? 'speed unavailable' : `${word.wpm} wpm`}${word.missed ? ', missed here' : ''}`;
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
        </span>
      )}
      <svg viewBox="0 0 600 28" preserveAspectRatio="none" role="group"
        aria-label={summary ? `Typing rhythm. ${summary}.` : 'Typing rhythm. Word speeds unavailable.'}>
        <path className="result-rhythm-line" pathLength="1"
          d={points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')} />
        {points.map((point, index) => (
          <g key={index} className="result-rhythm-point" role="img" aria-label={label(point)}
            tabIndex={index === tabStop ? 0 : -1}
            ref={el => { pointRefs.current[index] = el; }}
            onFocus={() => { setTabStop(index); setFocused(index); }}
            onBlur={() => setFocused(null)}
            onKeyDown={event => moveFocus(event, index)}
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

const QuoteResult: React.FC<QuoteResultProps> = (props) => {
  const { autoAdvance, autoAdvanceDelayMs: delay, onAutoNext, completion, seconds } = props;
  const [cancelled, setCancelled] = useState(false);
  const [saveState, setSaveState] = useState<keyof typeof SAVE_LABELS>('ready');
  const advanceTimer = useRef<number | undefined>(undefined);
  const remaining = useRef<HTMLSpanElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const saveRequest = useRef<AbortController | null>(null);
  const countingDown = autoAdvance && !cancelled;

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
  const race = difference === null ? '' : difference === 0
    ? 'You matched your last run.'
    : `${Math.abs(difference).toFixed(1)} s ${difference > 0 ? 'faster' : 'slower'} than your last run.`;

  return (
    <section className="result" aria-label="Result" onPointerEnter={onHover} onPointerMove={onHover}
      onFocusCapture={cancelAdvance} onClickCapture={cancelAdvance}>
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
      <RhythmStrip rhythm={completion.rhythm} />
      <p className="result-note">
        <span>{mistakesSentence(props.mistakes)}</span>
        {noticed && <> {noticed}</>}
        {race && <> {race}</>}
        {completion.personalBest && <em> Your fastest yet.</em>}
        {completion.streak > 1 && <em> Day {completion.streak} in a row.</em>}
      </p>
      {props.showAudioHint && (
        <p className="result-hint">
          Sound is available. Press Ctrl+M or the speaker button.{' '}
          <button type="button" className="link-button" onClick={props.onDismissAudioHint}>Got it</button>
        </p>
      )}
      <div className="result-actions">
        <button type="button" className="btn btn-primary result-next" onClick={props.onNext}>
          {countingDown && delay > 0 && (
            <span key={delay} className="result-next-fill" aria-hidden="true" style={{ animationDuration: `${delay}ms` }} />
          )}
          <span>Next quote</span>
          <kbd aria-hidden="true" className={countingDown && delay > 0 ? 'result-next-key is-counting' : undefined}>Enter</kbd>
          {countingDown && delay > 0 && <span ref={remaining} className="result-seconds">{Math.ceil(delay / 1000)} s</span>}
        </button>
        <button type="button" className="btn" onClick={props.onAgain}>Type again</button>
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
    </section>
  );
};

export default QuoteResult;
