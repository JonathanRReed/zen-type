import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import {
  recordSession,
  getHistory,
  getSettings,
  updateSettings,
  getStats,
  getStreak,
  isCleanQuote,
  getHints,
  markHint,
  getStoragePersistenceErrorEvent,
  type StorageFailureDetail,
  type SessionSummary,
} from '../utils/storage';
import { useSettings } from '../hooks/useSettings';
import { markInteractiveReady } from '../utils/interactiveReady';
import { computeTextMetrics } from '../lib/textMetrics';
import { useGlidingCaret } from '../hooks/useGlidingCaret';
import { loadQuotes, pickQuote, getFallbackQuotes, type Quote } from '../utils/quotes';
import QuoteResult, { type QuoteCompletion } from './QuoteResult';
import CustomTextDialog from './CustomTextDialog';
import PassageCredit from './PassageCredit';
import { audio } from '../utils/audio';
import { publishLiveStats, resetLiveStats } from '../utils/liveStats';
import { downloadShareCard } from '../utils/shareCard';
import { markTyping, clearTyping } from '../utils/focusMode';
import { INITIAL_TYPING, typingReducer, typedRuns, describeMistakes, rewindTarget, type TypingAction, type TypingState } from '../utils/typingEngine';
import { analyzeRhythm, ghostCursorAt, phraseAroundWord, recentQuoteAverage, type Rhythm, type TimedKey } from '../utils/rhythm';
import { isStrayTypingKey } from '../utils/strayKey';
import { feel, feelAt } from '../utils/feel';
import type { DailyBlank, DailyCheckpoint } from '../utils/daily';

/** Clean keys in a row before the caret warms: about five words. */
const FLOW_AFTER = 28;
const motionOff = (): boolean => document.documentElement.getAttribute('data-motion') === 'off';

const STATIC_FALLBACK_QUOTES = getFallbackQuotes();

interface QuoteTyperProps {
  quote: string;
  author?: string;
  source?: string;
  quoteId?: string;
  daily?: {
    label: React.ReactNode;
    practice: boolean;
    canGuess: boolean;
    blank?: DailyBlank;
    resume?: DailyCheckpoint;
    archive?: React.ReactNode;
    onLeave?: (checkpoint: DailyCheckpoint) => void;
    onTypePlain: () => void;
    onStart: () => void;
    onFinish: (summary: SessionSummary, rhythm: Rhythm, blankWord?: string) => void;
  };
}

interface ActiveQuote {
  id?: string;
  text: string;
  author?: string;
  source?: string;
}

interface PhraseDrill {
  phrase: string;
  finishedQuote: TypingState;
  trigger: SVGGElement;
}

const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' && (('ontouchstart' in window) || navigator.maxTouchPoints > 0);

/** Longer texts step the type down so a pasted paragraph still fits a screen. */
const sizeFor = (length: number): 'display' | 'long' | 'longer' =>
  length > 420 ? 'longer' : length > 190 ? 'long' : 'display';

const QuoteTyper: React.FC<QuoteTyperProps> = ({ quote, author, source, quoteId, daily }) => {
  const blank = daily?.blank;
  const settings = useSettings();
  const [active, setActive] = useState<ActiveQuote>({
    text: quote,
    ...(author ? { author } : {}),
    ...(source ? { source } : {}),
    ...(quoteId ? { id: quoteId } : {}),
  });
  const activeQuote = active.text;
  const initialTyping = daily?.resume?.state ?? INITIAL_TYPING;
  const [visibleTyping, setTyping] = useState(initialTyping);
  const typingRef = useRef(initialTyping);
  const keysRef = useRef<TimedKey[]>(daily?.resume?.keys ?? []);
  const replayRef = useRef<{ seconds: number; offsets?: number[] } | null>(null);
  const [drill, setDrill] = useState<PhraseDrill | null>(null);
  const drillRef = useRef<PhraseDrill | null>(null);
  const returnFocus = useRef<SVGGElement | null>(null);
  const ts = drill?.finishedQuote ?? visibleTyping;
  const { correct: correctChars, total: totalTyped, counts: errorCounts, complete: isComplete } = ts;
  const { cursor, errors, complete: visibleComplete } = visibleTyping;
  const visibleText = drill?.phrase ?? activeQuote;
  const atBlank = cursor === blank?.start;
  const blankRevealed = !!blank && cursor >= blank.end;
  const blankFound = blankRevealed && visibleTyping.blankWord?.toLowerCase() === blank.word;

  const [completion, setCompletion] = useState<QuoteCompletion | null>(null);
  const [showAudioHint, setShowAudioHint] = useState(false);
  const [touchIdle, setTouchIdle] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  // False for the passage that came with the page, true for every one after.
  const [replaced, setReplaced] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastAnnouncedProgress = useRef(0);
  const composingRef = useRef(false);
  const handledKeydownAtRef = useRef(0);
  const completedAtRef = useRef<number | null>(null);
  // Totals across the quotes finished in this sitting. The completion marker
  // lives with them, so the quote on screen is counted exactly once: as the
  // quote in progress until its totals are banked, and not again after.
  const [sitting, setSitting] = useState({
    timeSec: 0, correct: 0, total: 0, completedAt: null as number | null,
  });
  const banked = isComplete && ts.endedAt !== null && sitting.completedAt === ts.endedAt;
  const quotesRef = useRef<Quote[]>([]);
  const activeRef = useRef(active);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [progressAnnouncement, setProgressAnnouncement] = useState<string | null>(null);
  const [pacer, setPacer] = useState<{ index: number; replay: boolean } | null>(null);
  const progressTimeoutRef = useRef<number | null>(null);
  const autoAdvance = !!settings.autoAdvanceQuotes;
  const autoAdvanceDelay = Number(settings.autoAdvanceDelayMs ?? 1500);

  useEffect(() => { activeRef.current = active; }, [active]);

  const isDaily = !!daily;
  const onDailyStart = daily?.onStart;
  const onDailyLeave = daily?.onLeave;
  useEffect(() => {
    if (!onDailyLeave) return;
    const save = () => onDailyLeave({ state: typingRef.current, keys: keysRef.current });
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  }, [onDailyLeave]);

  // Schedule the next character boundary instead of polling between steps.
  useEffect(() => {
    if (!ts.startedAt || isComplete) return;
    const offsets = replayRef.current?.offsets;
    const targetWpm = settings.targetWpm ?? 0;
    if (!offsets && targetWpm <= 0) return;

    const startMs = ts.startedAt;
    const stepMs = 12_000 / targetWpm;
    let timer: number;
    const step = () => {
      const elapsed = Math.max(0, Date.now() - startMs);
      const index = offsets
        ? ghostCursorAt(offsets, elapsed)
        : Math.min(activeQuote.length - 1, Math.floor(elapsed / stepMs));
      setPacer({ index, replay: !!offsets });
      const next = offsets ? offsets[index] : index < activeQuote.length - 1 ? (index + 1) * stepMs : undefined;
      if (next !== undefined) timer = window.setTimeout(step, Math.max(1, Math.ceil(next - elapsed)));
    };
    timer = window.setTimeout(step, 0);
    return () => {
      window.clearTimeout(timer);
      setPacer(null);
    };
  }, [ts.startedAt, isComplete, activeQuote.length, settings.targetWpm]);

  // Apply actions in order even when several characters arrive in one input
  // event. Log only the keys the same reducer accepts, outside React render.
  const dispatch = useCallback((action: TypingAction) => {
    const previous = typingRef.current;
    const practicing = drillRef.current !== null;
    const now = practicing ? 0 : Date.now();
    const next = typingReducer(previous, action, now, blank);
    if (next === previous) return;
    if (previous.startedAt === null && next.startedAt !== null) onDailyStart?.();
    if (!practicing && action.type === 'type' && next.cursor !== previous.cursor) {
      // Anchor the next word's timing at the end of the blank, so time spent
      // choosing a word doesn't make the next copied word look slow.
      const index = next.cursor > previous.cursor + 1 ? next.cursor - 2 : previous.cursor;
      keysRef.current.push({ index, at: now, correct: !next.errors.has(index) });
    } else if (action.type === 'reset') {
      keysRef.current = [];
    }
    typingRef.current = next;
    setTyping(next);
  }, [blank, onDailyStart]);

  const handleReset = useCallback(() => {
    drillRef.current = null;
    setDrill(null);
    dispatch({ type: 'reset' });
    completedAtRef.current = null;
    setCompletion(null);
    setShowAudioHint(false);
    if (progressTimeoutRef.current !== null) {
      window.clearTimeout(progressTimeoutRef.current);
      progressTimeoutRef.current = null;
    }
    setProgressAnnouncement(null);
    lastAnnouncedProgress.current = 0;
    inputRef.current?.focus();
  }, [dispatch]);

  const tryPhrase = (index: number, trigger: SVGGElement) => {
    const phrase = phraseAroundWord(activeQuote, index);
    if (!phrase) return;
    const practice = { phrase, finishedQuote: typingRef.current, trigger };
    drillRef.current = practice;
    typingRef.current = INITIAL_TYPING;
    setTyping(INITIAL_TYPING);
    setDrill(practice);
    inputRef.current?.focus();
    setTouchIdle(false);
  };

  const closeDrill = () => {
    if (!drill) return;
    drillRef.current = null;
    typingRef.current = drill.finishedQuote;
    setTyping(drill.finishedQuote);
    returnFocus.current = drill.trigger;
    setDrill(null);
  };

  useLayoutEffect(() => {
    if (drill) return;
    returnFocus.current?.focus();
    returnFocus.current = null;
  }, [drill]);

  const elapsedSec = ts.startedAt && ts.endedAt ? (ts.endedAt - ts.startedAt) / 1000 : 0;
  const wpmValue = elapsedSec > 0 ? Math.round((correctChars / 5) / (elapsedSec / 60)) : 0;
  const accuracyValue = totalTyped === 0 ? 100 : Math.round((correctChars / totalTyped) * 100);
  const progressPct = Math.max(0, Math.min(100, Math.round((ts.cursor / Math.max(1, activeQuote.length)) * 100)));

  const nextQuote = useCallback((pool: Quote[]): Quote => {
    const s = getSettings();
    return pickQuote(pool, {
      lengths: s.quoteLengths ?? [],
      tags: s.quoteTags ?? [],
      ...(activeRef.current.id ? { excludeId: activeRef.current.id } : {}),
    });
  }, []);

  const loadNext = useCallback((next: Quote) => {
    replayRef.current = null;
    const value: ActiveQuote = {
      id: next.id,
      text: next.text,
      ...(next.author ? { author: next.author } : {}),
      ...(next.source ? { source: next.source } : {}),
    };
    activeRef.current = value;
    setActive(value);
    setReplaced(true);
    handleReset();
  }, [handleReset]);

  const onNext = useCallback(() => window.dispatchEvent(new CustomEvent('newQuote')), []);
  const onAutoNext = useCallback(() => {
    const pool = quotesRef.current.length ? quotesRef.current : STATIC_FALLBACK_QUOTES;
    loadNext(nextQuote(pool));
  }, [loadNext, nextQuote]);

  useEffect(() => {
    if (isDaily) {
      window.addEventListener('resetSession', handleReset);
      return () => window.removeEventListener('resetSession', handleReset);
    }
    let mounted = true;
    // The first passage came with the page. The rest of the pool is only
    // needed for the next one, so fetch it once the page has settled.
    const preload = () => {
      loadQuotes()
        .then(arr => { if (mounted) quotesRef.current = arr; })
        .catch(err => console.error('Failed to load quotes', err));
    };
    const preloadTimer = window.setTimeout(preload, 1500);

    const onNew = async () => {
      let pool = quotesRef.current;
      if (!pool.length) {
        try {
          pool = await loadQuotes();
          quotesRef.current = pool;
        } catch {
          pool = [];
        }
      }
      if (!pool.length) pool = STATIC_FALLBACK_QUOTES;
      loadNext(nextQuote(pool));
    };
    const onCustomQuote = (e: Event) => {
      const d = (e as CustomEvent).detail as { text: string } | undefined;
      const text = d?.text?.trim();
      if (text) loadNext({ id: `custom-${Date.now()}`, text, author: 'Your own text' });
    };
    const onOpenCustom = () => setCustomOpen(true);
    // Reset Session from the pause menu means "give me a fresh quote".
    const onReset = () => { void onNew(); };
    window.addEventListener('newQuote', onNew);
    window.addEventListener('loadCustomQuote', onCustomQuote);
    window.addEventListener('openCustomText', onOpenCustom);
    window.addEventListener('resetSession', onReset);
    return () => {
      mounted = false;
      window.clearTimeout(preloadTimer);
      window.removeEventListener('newQuote', onNew);
      window.removeEventListener('loadCustomQuote', onCustomQuote);
      window.removeEventListener('openCustomText', onOpenCustom);
      window.removeEventListener('resetSession', onReset);
    };
  }, [isDaily, handleReset, loadNext, nextQuote]);

  useEffect(() => {
    const handleStorageError = (e: Event) => {
      const detail = (e as CustomEvent<StorageFailureDetail>).detail;
      if (detail.action === 'write') {
        setStorageWarning('This browser is not saving data right now, so stats from this visit will not be kept.');
      }
    };
    const eventName = getStoragePersistenceErrorEvent();
    window.addEventListener(eventName, handleStorageError as EventListener);
    return () => window.removeEventListener(eventName, handleStorageError as EventListener);
  }, []);

  // Live numbers for the stats bar. Ticks once a second while the clock runs
  // and on every change while typing.
  useEffect(() => {
    if (!ts.startedAt) return;
    const startedAt = ts.startedAt;
    const tick = () => {
      const liveSec = banked ? 0 : Math.max(0, Math.floor(((ts.endedAt ?? Date.now()) - startedAt) / 1000));
      const totalSec = sitting.timeSec + liveSec;
      const minutes = Math.max(1 / 60, totalSec / 60);
      const aggCorrect = sitting.correct + (banked ? 0 : correctChars);
      const aggTyped = sitting.total + (banked ? 0 : totalTyped);
      publishLiveStats('quote', {
        time: totalSec,
        words: Math.floor(aggCorrect / 5),
        chars: aggCorrect,
        wpm: Math.round((aggCorrect / 5) / minutes),
        accuracy: aggTyped === 0 ? 100 : Math.round((aggCorrect / aggTyped) * 100),
        startedAt,
      });
    };
    tick();
    if (isComplete) return;
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [ts.startedAt, ts.endedAt, isComplete, banked, correctChars, totalTyped, sitting.timeSec, sitting.correct, sitting.total]);

  useEffect(() => () => { resetLiveStats('quote'); clearTyping(); }, []);

  const announceProgress = useCallback((percent: number) => {
    setProgressAnnouncement(`${percent}% complete`);
    if (progressTimeoutRef.current !== null) window.clearTimeout(progressTimeoutRef.current);
    progressTimeoutRef.current = window.setTimeout(() => {
      setProgressAnnouncement(null);
      progressTimeoutRef.current = null;
    }, 1000);
  }, []);

  // Progress milestones for screen readers.
  useEffect(() => {
    if (ts.cursor === 0) return;
    const progress = Math.floor((ts.cursor / Math.max(1, activeQuote.length)) * 100);
    for (const milestone of [25, 50, 75]) {
      if (progress >= milestone && lastAnnouncedProgress.current < milestone) {
        announceProgress(milestone);
        lastAnnouncedProgress.current = milestone;
      }
    }
  }, [ts.cursor, activeQuote.length, announceProgress]);

  useEffect(() => {
    if (!isComplete || !ts.startedAt || !ts.endedAt) return;
    if (completedAtRef.current === ts.endedAt) return;
    completedAtRef.current = ts.endedAt;
    clearTyping();

    const start = new Date(ts.startedAt);
    const end = new Date(ts.endedAt);
    const words = computeTextMetrics(activeRef.current.text).words;
    const minutes = (end.getTime() - start.getTime()) / 1000 / 60;
    const wpm = minutes > 0 ? Math.round((ts.correct / 5) / minutes) : 0;
    const accuracy = ts.total === 0 ? 100 : Math.round((ts.correct / ts.total) * 100);
    const rhythm = analyzeRhythm(activeRef.current.text, keysRef.current);

    const summary = {
      mode: 'quote' as const,
      startedAt: start,
      endedAt: end,
      wordsTyped: words,
      charactersTyped: activeRef.current.text.length,
      wpm,
      accuracy,
      ...(activeRef.current.id ? { quoteId: activeRef.current.id } : {}),
      errors: { ...ts.counts },
    };
    if (daily) {
      feelAt('finish', inputRef.current?.parentElement);
      daily.onFinish(summary, rhythm, ts.blankWord);
      return;
    }

    const stats = getStats();
    const history = getHistory();
    try {
      recordSession(summary);
    } catch (e) {
      console.error('Failed to record session', e);
    }
    let streak = 0;
    try { streak = getStreak(); } catch { /* storage blocked */ }
    const replay = replayRef.current;
    const plainReplay = replay !== null && !replay.offsets;
    setCompletion({
      streak,
      personalBest: !plainReplay && wpm > stats.bestWpm && stats.bestWpm > 0,
      rhythm,
      averageWpm: plainReplay ? null : recentQuoteAverage(history),
      passageNumber: Math.max(stats.quoteSessions, history.filter(session => session.mode === 'quote').length) + 1,
      firstClean: !rhythm.scars.size && !stats.hasCleanQuote && !history.some(isCleanQuote),
      previousSeconds: replay?.seconds ?? null,
      raced: !!replay?.offsets,
    });

    window.dispatchEvent(new CustomEvent('quoteComplete', { detail: summary }));

    const elapsed = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
    setSitting(prev => ({
      timeSec: prev.timeSec + elapsed,
      correct: prev.correct + ts.correct,
      total: prev.total + ts.total,
      completedAt: ts.endedAt,
    }));

    // The one-time nudge toward sound, after the first finished quote.
    try {
      const hints = getHints();
      if (!hints.audio && !getSettings().soundEnabled) {
        setShowAudioHint(true);
        markHint('audio');
      }
    } catch { /* storage blocked */ }

    announceProgress(100);

  }, [isComplete, ts.startedAt, ts.endedAt, ts.correct, ts.total, ts.counts, ts.blankWord, announceProgress, daily]);

  const { box: textRef, target: nowRef, caret: caretRef } = useGlidingCaret<HTMLParagraphElement, HTMLSpanElement, HTMLSpanElement>([cursor, visibleText, visibleComplete]);

  // The page answers each key on the thing that was touched. A clean word
  // sends a ripple through the scene from where it ended; a wrong key nudges
  // the caret, nothing louder; a long clean run warms the caret until the
  // next slip.
  const seenRef = useRef({ cursor: 0, errors: 0, clean: 0 });
  useLayoutEffect(() => {
    const seen = seenRef.current;
    const advanced = cursor > seen.cursor;
    const missed = errors.size > seen.errors && advanced;
    seen.cursor = cursor;
    seen.errors = errors.size;
    const passage = textRef.current?.parentElement;
    seen.clean = advanced && !missed ? seen.clean + 1 : 0;
    passage?.toggleAttribute('data-flow', seen.clean >= FLOW_AFTER);
    if (!advanced || drill) return;
    if (missed) {
      const caret = caretRef.current;
      if (caret && typeof caret.animate === 'function' && !motionOff()) {
        caret.animate(
          [{ translate: '0 0' }, { translate: '0.09em 0' }, { translate: '-0.06em 0' }, { translate: '0 0' }],
          { duration: 170, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        );
      }
      return;
    }
    const typed = activeQuote[cursor - 1];
    if (cursor < activeQuote.length && typed === ' ') {
      feelAt(/[.!?]["')\]]?$/.test(activeQuote.slice(Math.max(0, cursor - 3), cursor - 1)) ? 'sentence' : 'word', nowRef.current);
    }
  }, [cursor, errors, activeQuote, drill, caretRef, nowRef, textRef]);

  useEffect(() => {
    if (!completion) return;
    const box = textRef.current?.getBoundingClientRect();
    const x = box ? (box.left + box.width / 2) / window.innerWidth : 0.5;
    const y = box ? (box.top + box.height / 2) / window.innerHeight : 0.4;
    feel(completion.personalBest ? 'best' : 'finish', x, y);
  }, [completion, textRef]);

  const typeCharacter = useCallback((ch: string, timeStamp: number) => {
    const practice = drillRef.current;
    if (!practice) markTyping();
    dispatch({ type: 'type', ch, ts: timeStamp, quote: practice?.phrase ?? activeRef.current.text, debounceMs: Math.max(0, getSettings().debounceMs || 0) });
  }, [dispatch]);

  const backspace = useCallback(() => {
    dispatch({ type: 'backspace' });
  }, [dispatch]);

  /** One keystroke, a character or Backspace, as typed on a physical keyboard. */
  const deliverKey = useCallback((key: string, repeat: boolean, timeStamp: number) => {
    audio.keyDown(key, { repeat });
    handledKeydownAtRef.current = timeStamp;
    if (key === 'Backspace') backspace();
    else typeCharacter(key, timeStamp);
  }, [backspace, typeCharacter]);

  // Desktop path: keydown carries the character with the least latency.
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.nativeEvent.isComposing || composingRef.current) return;
    if (drill && e.key === 'Escape') {
      handleDrillEscape(e);
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      deliverKey('Backspace', e.repeat, e.timeStamp);
      return;
    }
    if (e.key === 'Enter') {
      // With the quote finished, Enter is "next quote". Mid-quote it does nothing.
      if (isComplete && !drill && !e.repeat) {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('newQuote'));
      }
      return;
    }
    if (e.key === 'Tab' || e.key === 'Escape') return;
    if (e.key.length === 1) {
      e.preventDefault();
      deliverKey(e.key, e.repeat, e.timeStamp);
      return;
    }
    if (e.key === 'Shift' || e.key === 'CapsLock') {
      audio.keyDown(e.key, { repeat: e.repeat });
    }
  };

  const handleDrillEscape = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeDrill();
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLInputElement>) => {
    audio.keyUp(e.key);
  };

  // Mobile path: on-screen keyboards report most keys as "Unidentified" on
  // keydown and deliver the text through input events instead. Composed
  // words arrive whole and are fed through character by character.
  const consumeInputValue = (el: HTMLInputElement, timeStamp: number) => {
    const value = el.value;
    if (!value) return;
    el.value = '';
    const chars = Array.from(value);
    for (const ch of chars) typeCharacter(ch, timeStamp);
    const first = chars[0];
    if (first) {
      audio.keyDown(first);
      window.setTimeout(() => audio.keyUp(first), 60);
    }
  };

  const handleBeforeInput = (e: React.FormEvent<HTMLInputElement>) => {
    const native = e.nativeEvent as InputEvent;
    const type = native.inputType;
    // Already handled on keydown a moment ago (desktop): swallow the echo.
    if (e.timeStamp - handledKeydownAtRef.current < 8) {
      e.preventDefault();
      return;
    }
    if (type === 'deleteContentBackward' && !composingRef.current) {
      e.preventDefault();
      audio.keyDown('Backspace');
      window.setTimeout(() => audio.keyUp('Backspace'), 60);
      backspace();
      return;
    }
    if (type === 'insertText' && typeof native.data === 'string' && native.data.length > 0 && !composingRef.current) {
      e.preventDefault();
      const chars = Array.from(native.data);
      for (const ch of chars) typeCharacter(ch, e.timeStamp);
      const first = chars[0];
      if (first) {
        audio.keyDown(first);
        window.setTimeout(() => audio.keyUp(first), 60);
      }
    }
  };

  const handleInput = (e: React.FormEvent<HTMLInputElement>) => {
    if (composingRef.current) return;
    consumeInputValue(e.currentTarget, e.timeStamp);
  };

  const handleCompositionStart = () => { composingRef.current = true; };
  const handleCompositionEnd = (e: React.CompositionEvent<HTMLInputElement>) => {
    composingRef.current = false;
    consumeInputValue(e.currentTarget, e.timeStamp);
  };

  // Focus management: keep the hidden input focused so typing never triggers
  // the browser's find bar, but never steal focus from an open dialog.
  useEffect(() => {
    inputRef.current?.focus();
    const input = inputRef.current;
    if (!input) return;
    let blurTimeout: number | null = null;
    const onBlur = () => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (blurTimeout !== null) window.clearTimeout(blurTimeout);
      blurTimeout = window.setTimeout(() => {
        const activeEl = document.activeElement;
        if (!activeEl || activeEl === document.body || activeEl === document.documentElement) {
          if (!isTouchDevice()) inputRef.current?.focus();
          else setTouchIdle(true);
        }
        blurTimeout = null;
      }, 0);
    };
    const onFocusTyping = () => inputRef.current?.focus();
    input.addEventListener('blur', onBlur);
    window.addEventListener('focusTyping', onFocusTyping);
    return () => {
      input.removeEventListener('blur', onBlur);
      window.removeEventListener('focusTyping', onFocusTyping);
      if (blurTimeout !== null) window.clearTimeout(blurTimeout);
    };
  }, []);

  // A key pressed with focus elsewhere (the theme button after a mouse pick,
  // say) is typed too, not only used to bring focus back. A finished quote
  // takes no more letters, so then the keys are left where they are.
  const completeRef = useRef(isComplete);
  useEffect(() => { completeRef.current = isComplete; }, [isComplete]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((completeRef.current && !drillRef.current) || !isStrayTypingKey(e)) return;
      e.preventDefault();
      inputRef.current?.focus();
      deliverKey(e.key, e.repeat, e.timeStamp);
    };
    window.addEventListener('keydown', handler, { capture: true });
    return () => window.removeEventListener('keydown', handler, { capture: true });
  }, [deliverKey]);

  // On touch devices a programmatic focus() at load does not open the
  // keyboard, so the tap prompt stays until the first real tap or keystroke.
  useEffect(() => {
    if (!isTouchDevice()) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTouchIdle(true);
  }, []);
  const showTapHint = touchIdle && cursor === 0 && !visibleComplete;

  useEffect(() => {
    const releaseReady = isDaily ? undefined : markInteractiveReady('typing');
    return () => {
      releaseReady?.();
      if (progressTimeoutRef.current !== null) window.clearTimeout(progressTimeoutRef.current);
    };
  }, [isDaily]);

  const focusInput = () => {
    inputRef.current?.focus();
    setTouchIdle(false);
  };

  const scars = drill ? undefined : completion?.rhythm.scars;
  const runs = useMemo(() => typedRuns(visibleText, cursor, errors, scars), [visibleText, cursor, errors, scars]);
  const paceIndex = pacer?.index ?? -1;
  const paceInBlank = blank && paceIndex >= blank.start && paceIndex < blank.end;
  const paceAhead = !isComplete && !paceInBlank && paceIndex > cursor && paceIndex < activeQuote.length ? paceIndex : -1;
  const paceBehind = !isComplete && pacer?.replay && pacer.index < cursor ? pacer.index : -1;
  const paceClass = pacer?.replay ? 'q-pace q-ghost' : 'q-pace';
  const rewind = visibleComplete ? null : rewindTarget(visibleTyping);
  const markRewind = (text: string, start: number) => {
    const index = rewind === null ? -1 : rewind - start;
    if (index < 0 || index >= text.length) return text;
    return <>{text.slice(0, index)}<span className="q-rewind">{text[index]}</span>{text.slice(index + 1)}</>;
  };
  const passageSlice = (start: number, end = visibleText.length) => {
    const wordEnd = blank ? blank.start + blank.word.length : 0;
    if (!blank || start >= wordEnd || end <= blank.start) {
      return markRewind(visibleText.slice(start, end), start);
    }
    return (
      <>
        {markRewind(visibleText.slice(start, blank.start), start)}
        {start <= blank.start && (
          <span
            className="daily-blank"
            data-current={atBlank ? '' : undefined}
            data-found={blankFound ? '' : undefined}
            style={{ minInlineSize: `${blank.word.length}ch` }}
          >
            {blankRevealed && <span className="daily-blank-answer">{blank.word}</span>}
            {atBlank || blankRevealed ? (
              <span className="daily-blank-word">{visibleTyping.blankWord || '\u00a0'}</span>
            ) : <span className="sr-only">Missing word</span>}
          </span>
        )}
        {markRewind(visibleText.slice(wordEnd, end), wordEnd)}
      </>
    );
  };
  const drillSlips = visibleTyping.total - visibleTyping.correct;
  const drillOutcome = drill && visibleComplete
    ? drillSlips === 0 ? 'Clean.' : `${drillSlips} ${drillSlips === 1 ? 'slip' : 'slips'}.`
    : '';

  const handleAgain = (race: boolean) => {
    replayRef.current = completion
      ? { seconds: elapsedSec, ...(race ? { offsets: completion.rhythm.offsets } : {}) }
      : null;
    handleReset();
  };

  const shareCard = (signal: AbortSignal) =>
    downloadShareCard({
      timeSec: elapsedSec,
      wpm: wpmValue,
      accuracy: accuracyValue,
      ...(completion?.streak ? { streak: completion.streak } : {}),
      quote: activeQuote,
      mistakes: describeMistakes(errorCounts),
      ...(active.author ? { author: active.author } : {}),
      ...(active.source ? { source: active.source } : {}),
      bestWpm: !!completion?.personalBest,
    }, signal);

  return (
    <div className={`quote-stage${daily ? ' daily-stage' : ''}${isComplete ? ' is-complete' : ''}`}>
      <div role="status" aria-live="polite" className="sr-only">
        {drill ? drillOutcome || `Type this phrase. ${drill.phrase}` :
          atBlank ? 'Type a word, then press Space.' :
          blankRevealed && cursor === blank.end ? `The writer's word was ${blank.word}.` : progressAnnouncement ?? ''}
      </div>
      {storageWarning && (
        <div className="notice notice-warn" role="alert">
          <p>{storageWarning}</p>
          <button type="button" className="notice-close" onClick={() => setStorageWarning(null)} aria-label="Dismiss warning">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
      )}
      {/* Tapping anywhere on the passage focuses the input so on-screen
          keyboards open; it is the only way touch devices can type. The
          passage itself is not a control: the keyboard-reachable element is
          the input inside it, and the handlers only forward taps to it. */}
      {/* eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-static-element-interactions */}
      <div
        className="passage"
        data-size={sizeFor(visibleText.length)}
        // Both: pointerdown so iOS treats it as the gesture that may open the
        // keyboard, click because a tap on a non-focusable box would otherwise
        // move focus to the body right after.
        onPointerDown={focusInput}
        onClick={focusInput}
      >
        {daily?.label}
        <input
          ref={inputRef}
          type="text"
          className="quote-input"
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          onBeforeInput={handleBeforeInput}
          onInput={handleInput}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          // Tab switches modes only while typing a full passage.
          data-typing-surface={!isComplete ? 'quote' : undefined}
          aria-label={drill ? 'Type the phrase shown here' : 'Type the quote shown here'}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="text"
          enterKeyHint="done"
        />
        <p
          key={activeQuote}
          ref={textRef}
          className={`passage-text${replaced ? ' is-next' : ''}`}
          data-cursor={cursor}
          data-errors={errors.size}
        >
          {runs.map(run => {
            const offset = paceBehind - run.start;
            return (
              <span key={run.key} className={`q-${run.kind}`}>
                {offset < 0 || offset >= run.text.length ? passageSlice(run.start, run.start + run.text.length) : (
                  <>
                    {passageSlice(run.start, paceBehind)}
                    <span className={paceClass}>{passageSlice(paceBehind, paceBehind + 1)}</span>
                    {passageSlice(paceBehind + 1, run.start + run.text.length)}
                  </>
                )}
              </span>
            );
          })}
          {cursor < visibleText.length && (
            <span ref={nowRef} className="q-now">{passageSlice(cursor, cursor + 1)}</span>
          )}
          {paceAhead === -1 ? (
            passageSlice(cursor + 1)
          ) : (
            <>
              {passageSlice(cursor + 1, paceAhead)}
              <span className={paceClass}>{passageSlice(paceAhead, paceAhead + 1)}</span>
              {passageSlice(paceAhead + 1)}
            </>
          )}
          {!visibleComplete && <span ref={caretRef} className="passage-caret" aria-hidden="true" />}
        </p>
        {!drill && (
          <>
            <PassageCredit
              {...(active.author ? { author: active.author } : {})}
              {...(active.source ? { source: active.source } : {})}
              concealed={daily && !daily.practice ? (daily.canGuess ? 'Guess the writer when you finish.' : 'The source is revealed when you finish.') : undefined}
            />
            <div
              className="passage-meter"
              role="progressbar"
              aria-label="Quote progress"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <i style={{ transform: `scaleX(${progressPct / 100})` }} />
            </div>
          </>
        )}
        {showTapHint && (
          <button type="button" className="quote-tap-hint" onClick={focusInput}>
            Tap to start typing
          </button>
        )}
      </div>
      {blank && (ts.startedAt === null || atBlank) && (
        <div className="daily-plain">
          <span>Type a word, then press Space.</span>
          {ts.startedAt === null && <button type="button" className="daily-action" onClick={daily?.onTypePlain}>Type it plain</button>}
        </div>
      )}
      {ts.startedAt === null && daily?.archive}

      {drill && (
        <div className="phrase-actions">
          <button type="button" className="btn" onClick={closeDrill} onKeyDown={handleDrillEscape}>
            Back to result <kbd aria-hidden="true">Esc</kbd>
          </button>
          {drillOutcome && <span className="phrase-outcome" aria-hidden="true">{drillOutcome}</span>}
        </div>
      )}

      {isComplete && completion && (
        <QuoteResult
          wpm={wpmValue}
          accuracy={accuracyValue}
          seconds={elapsedSec}
          mistakes={describeMistakes(errorCounts)}
          completion={completion}
          showStats={settings.showStats}
          hidden={!!drill}
          quoteId={active.id?.startsWith('custom-') ? undefined : active.id}
          showAudioHint={showAudioHint}
          autoAdvance={autoAdvance}
          autoAdvanceDelayMs={Number.isFinite(autoAdvanceDelay) ? Math.max(0, autoAdvanceDelay) : 1500}
          onDismissAudioHint={() => setShowAudioHint(false)}
          onNext={onNext}
          onAutoNext={onAutoNext}
          onAgain={() => handleAgain(false)}
          onRace={() => handleAgain(true)}
          onDrill={tryPhrase}
          onSave={shareCard}
          onProgress={() => window.dispatchEvent(new CustomEvent('toggleProgress', { detail: true }))}
          onToggleAutoAdvance={() => updateSettings({ autoAdvanceQuotes: !autoAdvance })}
        />
      )}

      {customOpen && (
        <CustomTextDialog
          onClose={() => { setCustomOpen(false); inputRef.current?.focus(); }}
          onSubmit={(text) => {
            setCustomOpen(false);
            window.dispatchEvent(new CustomEvent('loadCustomQuote', { detail: { text } }));
          }}
        />
      )}
    </div>
  );
};

export default QuoteTyper;
