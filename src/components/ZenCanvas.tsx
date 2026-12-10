import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { markInteractiveReady } from '../utils/interactiveReady';
import {
  getSettings,
  recordSession,
  updateSettings,
  type Settings,
  getStoragePersistenceErrorEvent,
  type StorageFailureDetail,
} from '../utils/storage';
import { useSettings } from '../hooks/useSettings';
import { useMotionPreference } from '../hooks/useMotionPreference';
import { useKeyboardInset } from '../hooks/useKeyboardInset';
import type { Draft } from '../lib/draftStore';
// Load IndexedDB separately from the typing surface.
const draftStore = () => import('../lib/draftStore');
import { audio } from '../utils/audio';
import { publishLiveStats, resetLiveStats } from '../utils/liveStats';
import { feel } from '../utils/feel';
import { EchoCooldown } from '../data/echoes';
import { motionAllowed } from '../utils/motion';
import {
  PROMPT_GOAL_WORDS,
  countWords,
  localDateKey,
  promptDraftTitle,
  promptForDate,
  promptTextAt,
  readDailyPromptRecord,
  writeDailyPromptRecord,
  type DailyPromptRecord,
} from '../utils/dailyPrompt';
import { markTyping, clearTyping } from '../utils/focusMode';
import { IconClose } from './icons';
import { isStrayTypingKey } from '../utils/strayKey';
import { takeBackCommit, type ZenCommit } from '../utils/zenTranscript';
import DeepestWordNote from './DeepestWordNote';

// Zen mode: every committed word becomes a token that rises and fades on a
// 2D canvas. The ambient scene behind it is the AmbientLayer's job; this file
// only draws what the typist made.

interface Token {
  id: number;
  text: string;
  /** Half the rendered width, for keeping new words off the ones still low. */
  half: number;
  x: number;
  y: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  maxLifetime: number;
  birth: number;
  weight: number;
  opacity: number;
  returning?: { at: number; x: number; y: number };
}

interface Burst {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  decay: number;
}

interface Palette {
  text: string;
  accent: string;
  accent2: string;
  font: string;
}

const FALLBACK_PALETTE: Palette = {
  text: '#f1ece2',
  accent: '#c4a7e7',
  accent2: '#9ccfd8',
  font: "'Newsreader', Georgia, serif",
};

/** Token type size in CSS pixels: a little smaller on a phone. */
const tokenSize = (width: number): number => (width < 640 ? 19 : 23);

/** Word counts in one sitting that get a passing note. */
const ZEN_MILESTONES = [50, 100, 250, 500, 1000, 2000, 5000];
const RECENT_DRAFT_MS = 12 * 60 * 60 * 1000;
const DRAFT_WAIT_MS = 3500;
const SAVED_BEAT_MS = 450;
const TAKE_BACK_MS = 150;

function paragraphBreak(body: string): string {
  return body.endsWith('\n\n') ? '' : body.endsWith('\n') ? '\n' : '\n\n';
}

async function withDraftTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('Draft storage timed out')), DRAFT_WAIT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

interface WordCommit extends ZenCommit {
  tokenId: number;
  goalDoneAt: number;
}

/** Today's prompt as this sitting found it. */
interface DailyPromptState {
  dateKey: string;
  index: number;
  text: string;
  record: DailyPromptRecord | null;
}

function readTodaysPrompt(): DailyPromptState {
  const today = promptForDate();
  const record = readDailyPromptRecord(today.dateKey);
  // A saved day keeps the prompt it was shown, even if the list has changed since.
  const saved = record ? promptTextAt(record.index) : null;
  return saved && record
    ? { dateKey: today.dateKey, index: record.index, text: saved, record }
    : { ...today, record };
}

/** The prompt being written to: the draft it goes into and its running count. */
interface PromptGoal {
  dateKey: string;
  index: number;
  draftId: string;
  words: number;
  doneAt: number;
  reveal?: AbortController;
}

interface ZenCanvasProps {
  maxTokens?: number;
}

const ZenCanvas: React.FC<ZenCanvasProps> = ({ maxTokens = 160 }) => {
  const settings = useSettings();
  const { reducedMotion: rm } = useMotionPreference();
  const keyboardInset = useKeyboardInset();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const tokensRef = useRef<Token[]>([]);
  const burstsRef = useRef<Burst[]>([]);
  const tokenIdRef = useRef(0);
  const lastLaneRef = useRef(-1);
  const lastFrameMsRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const animateRef = useRef<((nowMs: number) => void) | null>(null);
  const paletteRef = useRef<Palette>(FALLBACK_PALETTE);
  const sizeRef = useRef({ width: 1, height: 1, dpr: 1 });
  const settingsRef = useRef<Settings>(settings);
  const rmRef = useRef(rm);
  const [inputValue, setInputValue] = useState('');
  const [isCommitting, setIsCommitting] = useState(false);
  const commitPulseTimerRef = useRef<number | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  // Session counters. The clock starts on the first keystroke, not on mount.
  const statsRef = useRef({ words: 0, chars: 0, startedAt: 0, recordedWords: 0, recordedChars: 0, recordedAt: 0 });
  const lastStatsEmitRef = useRef(0);
  const perfGuardRef = useRef(false);
  const frameTimesRef = useRef<number[]>([]);

  const transcriptRef = useRef('');
  const composingRef = useRef(false);
  const lastCommitRef = useRef<WordCommit | null>(null);
  const continueParagraphRef = useRef(false);
  const activeDraftIdRef = useRef<string | null>(null);
  const draftInitPromiseRef = useRef<Promise<void> | null>(null);
  const draftDirtyRef = useRef(false);
  const draftWriteRef = useRef<{ id: string; saved: Promise<void> } | null>(null);
  const draftSaveTimerRef = useRef<number | null>(null);
  const returnDecidedRef = useRef(false);
  const [returnDraft, setReturnDraft] = useState<Draft | null | undefined>(undefined);
  const [finishState, setFinishState] = useState<'saving' | 'saved' | null>(null);
  const finishInFlightRef = useRef(false);
  const finishBeatRef = useRef<number | null>(null);

  const [flowSecondsLeft, setFlowSecondsLeft] = useState<number | null>(null);
  const [flowCompleted, setFlowCompleted] = useState(false);
  const [flowSummary, setFlowSummary] = useState<{ words: number; minutes: number; wpm: number } | null>(null);
  const flowIntervalRef = useRef<number | null>(null);
  const flowMinutes = settings.timedFlowMinutes ?? 0;
  // A quiet note when the session passes a round number of words, or the
  // prompt of the day reaches its goal.
  const [milestone, setMilestone] = useState<{ key: number; text: string } | null>(null);

  // Prompt of the day. Offered above an empty line, kept out of the way of
  // anyone who just starts typing.
  const [daily, setDaily] = useState<DailyPromptState>(readTodaysPrompt);
  const [today, setToday] = useState(() => localDateKey());
  const promptIsPast = daily.dateKey !== today;
  const goalRef = useRef<PromptGoal | null>(null);
  const [goalWords, setGoalWords] = useState<number | null>(null);
  const promptAttached = goalWords !== null;
  const [goalDone, setGoalDone] = useState(false);
  const [goalJustDone, setGoalJustDone] = useState(false);
  const [started, setStarted] = useState(false);
  const [hasCommitted, setHasCommitted] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const echoCooldownRef = useRef<EchoCooldown | null>(null);
  const stillEchoTimerRef = useRef<number | undefined>(undefined);
  const [stillEcho, setStillEcho] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => { settingsRef.current = settings; }, [settings]);
  useEffect(() => { rmRef.current = rm; }, [rm]);

  const readPalette = useCallback(() => {
    if (typeof document === 'undefined') return;
    const css = getComputedStyle(document.documentElement);
    const get = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    paletteRef.current = {
      text: get('--rp-text', FALLBACK_PALETTE.text),
      accent: get('--theme-accent', FALLBACK_PALETTE.accent),
      accent2: get('--theme-accent-2', FALLBACK_PALETTE.accent2),
      font: get('--typing-font', FALLBACK_PALETTE.font),
    };
  }, []);

  useEffect(() => {
    readPalette();
    // The theme class lands a moment after the event; read once it has.
    let timer: number | null = null;
    const onTheme = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(readPalette, 60);
    };
    window.addEventListener('themeChanged', onTheme);
    window.addEventListener('fontChanged', readPalette);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('themeChanged', onTheme);
      window.removeEventListener('fontChanged', readPalette);
    };
  }, [readPalette]);

  const flagDraftFailure = useCallback((err: unknown) => {
    console.error('[zen] draft write failed', err);
    setStorageWarning(current => current ?? 'This browser refused to save your draft. Copy anything you want to keep.');
  }, []);

  const saveDraft = useCallback(() => {
    if (draftSaveTimerRef.current !== null) window.clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = null;
    const id = activeDraftIdRef.current;
    if (!id) return;
    if (!draftDirtyRef.current) return draftWriteRef.current?.id === id ? draftWriteRef.current.saved : undefined;

    const body = transcriptRef.current;
    draftDirtyRef.current = false;
    // Capture both values at flush time. IndexedDB orders the writes, and
    // an older completion cannot clear the dirty flag for newer typing.
    const saved = withDraftTimeout(draftStore().then(store => store.updateDraftBody(id, body)));
    const write = { id, saved };
    draftWriteRef.current = write;
    void saved.catch(err => {
      if (draftWriteRef.current !== write || activeDraftIdRef.current !== id) return;
      draftDirtyRef.current = true;
      flagDraftFailure(err);
    });
    return saved;
  }, [flagDraftFailure]);

  const ensureDraftInitialized = useCallback(() => {
    if (activeDraftIdRef.current || draftInitPromiseRef.current) return;
    const title = `Zen session, ${new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
    const create = draftStore().then(async store => ({ store, draft: await store.createDraft(title, 'zen') }));
    draftInitPromiseRef.current = withDraftTimeout(create)
      .then(({ store, draft }) => {
        if (activeDraftIdRef.current || !transcriptRef.current) return;
        activeDraftIdRef.current = draft.id;
        store.setActiveDraftId(draft.id);
      })
      .catch((err) => {
        flagDraftFailure(err);
      })
      .finally(() => {
        draftInitPromiseRef.current = null;
        if (activeDraftIdRef.current && draftDirtyRef.current) saveDraft();
      });
  }, [saveDraft, flagDraftFailure]);

  const scheduleDraftSave = useCallback(() => {
    if (draftSaveTimerRef.current !== null) window.clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = null;
      saveDraft();
    }, 1000);
  }, [saveDraft]);

  const markDraftDirty = useCallback(() => {
    draftDirtyRef.current = true;
    scheduleDraftSave();
  }, [scheduleDraftSave]);

  const decideReturn = useCallback(() => {
    returnDecidedRef.current = true;
    setReturnDraft(null);
  }, []);

  useEffect(() => {
    const handleDraftChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { id: string | null };
      // Our own freshly created draft announces itself too. Its body is
      // empty, and loading it here would wipe the first word just typed.
      if (detail.id === activeDraftIdRef.current) return;
      decideReturn();
      saveDraft();
      lastCommitRef.current = null;
      continueParagraphRef.current = false;
      activeDraftIdRef.current = detail.id;
      draftDirtyRef.current = false;
      transcriptRef.current = '';
      setHasCommitted(false);
      // Another draft took the line, so the words no longer go to the prompt.
      if (goalRef.current && goalRef.current.draftId !== detail.id) {
        goalRef.current = null;
        setGoalWords(null);
        setGoalJustDone(false);
      }
      if (detail.id) {
        const id = detail.id;
        draftStore().then(store => store.getDraft(id)).then(draft => {
          if (draft && activeDraftIdRef.current === id && !draftDirtyRef.current) {
            transcriptRef.current = draft.body;
            setHasCommitted(!!draft.body);
          }
        }).catch(flagDraftFailure);
      }
    };
    window.addEventListener('activeDraftChanged', handleDraftChange as EventListener);
    return () => {
      window.removeEventListener('activeDraftChanged', handleDraftChange as EventListener);
      saveDraft();
    };
  }, [decideReturn, flagDraftFailure, saveDraft]);

  const attachDraft = useCallback((draft: Draft, setActive: (id: string) => void) => {
    const typedMeanwhile = transcriptRef.current;
    // Delay inserting a paragraph until the first new commit. If a prompt
    // was still loading when it arrived, move the undo boundary with it.
    const prefix = draft.body && typedMeanwhile ? paragraphBreak(draft.body) : '';
    transcriptRef.current = draft.body + prefix + typedMeanwhile;
    setHasCommitted(!!transcriptRef.current);
    continueParagraphRef.current = !!draft.body && !typedMeanwhile;
    const last = lastCommitRef.current;
    if (last && draft.body) {
      lastCommitRef.current = last.start === 0
        ? { ...last, start: draft.body.length, prefix }
        : { ...last, start: draft.body.length + prefix.length + last.start };
    }
    activeDraftIdRef.current = draft.id;
    setActive(draft.id);
  }, []);

  const revealDeepest = useCallback((goal: PromptGoal, body: string, prompt: string) => {
    if (!getSettings().deepestWord) return;
    const reveal = new AbortController();
    const { dateKey, index, draftId, doneAt } = goal;
    goal.reveal = reveal;
    void import('../utils/deepestWord').then(async ({ findDeepestWord }) => {
      if (reveal.signal.aborted || !getSettings().deepestWord) return;
      const deepest = await findDeepestWord(body, prompt, reveal.signal);
      if (!deepest || reveal.signal.aborted || !getSettings().deepestWord) return;
      const current = readDailyPromptRecord(dateKey);
      if (current && (current.draftId !== draftId || current.doneAt !== doneAt || current.deepest)) return;
      if (!current && (goalRef.current !== goal || goal.doneAt !== doneAt)) return;
      const record = current && writeDailyPromptRecord(dateKey, { index }, { deepest });
      setDaily(day => day.dateKey === dateKey && day.record?.draftId === draftId
        ? { ...day, record: record ?? { ...day.record, words: goal.words, doneAt, deepest } }
        : day);
    }).catch(() => {
      // The prompt is already complete if the word list is unavailable.
    });
  }, []);

  const restorePrompt = useCallback((prompt: DailyPromptState, draftId: string) => {
    const words = countWords(transcriptRef.current);
    const previous = readDailyPromptRecord(prompt.dateKey) ?? prompt.record;
    const sameDraft = previous?.draftId === draftId;
    const reachedGoal = !(sameDraft && previous.doneAt) && words >= PROMPT_GOAL_WORDS;
    const doneAt = (sameDraft && previous.doneAt) || (reachedGoal ? Date.now() : 0);
    const goal = { dateKey: prompt.dateKey, index: prompt.index, draftId, words, doneAt };
    goalRef.current = goal;
    const patch = { index: prompt.index, draftId, words, dismissed: false, doneAt, ...(!sameDraft && { deepest: undefined }) };
    const record = writeDailyPromptRecord(prompt.dateKey, prompt, patch);
    setDaily({ ...prompt, record: record ?? { ...(sameDraft && previous), ...patch } });
    setGoalWords(words);
    setGoalDone(!!doneAt);
    setGoalJustDone(reachedGoal);
    if (reachedGoal) revealDeepest(goal, transcriptRef.current, prompt.text);
  }, [revealDeepest]);

  const attachPrompt = useCallback((prompt: DailyPromptState) => {
    if (draftInitPromiseRef.current) return;
    decideReturn();
    const resumeId = prompt.record?.draftId;
    const load = draftStore().then(async store => {
      const draft = resumeId ? await store.getDraft(resumeId) : undefined;
      return { store, draft: draft ?? await store.createDraft(promptDraftTitle(prompt.text)) };
    });
    draftInitPromiseRef.current = withDraftTimeout(load)
      .then(({ store, draft }) => {
        if (activeDraftIdRef.current) return;
        attachDraft(draft, store.setActiveDraftId);
        restorePrompt(prompt, draft.id);
      })
      .catch(flagDraftFailure)
      .finally(() => {
        draftInitPromiseRef.current = null;
        if (activeDraftIdRef.current && draftDirtyRef.current) saveDraft();
      });
  }, [attachDraft, decideReturn, flagDraftFailure, restorePrompt, saveDraft]);

  useEffect(() => {
    let alive = true;
    const { record } = readTodaysPrompt();
    const lookup = draftStore().then(async store => {
      if (record?.draftId && !record.dismissed) {
        const draft = await store.getDraft(record.draftId);
        if (draft) return draft;
      }
      return store.findRecentZenDraft(Date.now() - RECENT_DRAFT_MS);
    });
    void withDraftTimeout(lookup).then(draft => {
      if (alive && !returnDecidedRef.current) setReturnDraft(draft ?? null);
    }, () => {
      if (alive && !returnDecidedRef.current) setReturnDraft(null);
    });
    return () => { alive = false; };
  }, []);

  const startBlank = useCallback(() => {
    decideReturn();
    inputRef.current?.focus();
  }, [decideReturn]);

  const continueDraft = useCallback(() => {
    if (!returnDraft || returnDecidedRef.current) return;
    const draft = returnDraft;
    startBlank();
    draftInitPromiseRef.current = draftStore().then(store => {
      if (activeDraftIdRef.current) return;
      attachDraft(draft, store.setActiveDraftId);
      if (draft.id === daily.record?.draftId) restorePrompt(daily, draft.id);
    }).catch(flagDraftFailure).finally(() => {
      draftInitPromiseRef.current = null;
      if (draftDirtyRef.current) saveDraft();
    });
  }, [attachDraft, daily, flagDraftFailure, restorePrompt, returnDraft, saveDraft, startBlank]);

  // Said once, after the page has settled, so it is not lost in the load.
  useEffect(() => {
    if (returnDraft !== null || started || daily.record?.dismissed || daily.record?.draftId) return;
    const timer = window.setTimeout(() => setAnnouncement(`Today's prompt: ${daily.text}`), 900);
    return () => window.clearTimeout(timer);
  }, [daily, returnDraft, started]);

  // Refresh an idle prompt at midnight. Keep the prompt of an open draft pinned.
  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const now = new Date();
      const date = localDateKey(now);
      setToday(date);
      if (!promptAttached && date !== daily.dateKey) setDaily(readTodaysPrompt());
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = window.setTimeout(refresh, next.getTime() - now.getTime());
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [daily.dateKey, promptAttached]);

  const choosePrompt = useCallback(() => {
    attachPrompt(daily);
    inputRef.current?.focus();
  }, [attachPrompt, daily]);

  /** Bring a set-aside prompt back: offered again, or reopened if it was begun. */
  const reopenPrompt = useCallback(() => {
    const record = writeDailyPromptRecord(daily.dateKey, daily, { dismissed: false });
    const next = { ...daily, record: record ?? (daily.record ? { ...daily.record, dismissed: false } : null) };
    setDaily(next);
    if (next.record?.draftId) attachPrompt(next);
    inputRef.current?.focus();
  }, [attachPrompt, daily]);

  /** Persist whatever has been typed since the last flush. Safe to call often. */
  const flushSession = useCallback(() => {
    const s = statsRef.current;
    const words = s.words - s.recordedWords;
    const chars = Math.max(0, s.chars - s.recordedChars);
    if (words <= 0 || !s.startedAt) return;
    const startedAt = new Date(s.recordedAt || s.startedAt);
    const endedAt = new Date();
    try {
      recordSession({ mode: 'zen', startedAt, endedAt, wordsTyped: words, charactersTyped: chars });
    } catch (e) {
      console.error('[zen] record failed', e);
    }
    s.recordedWords = s.words;
    s.recordedChars = s.chars;
    s.recordedAt = endedAt.getTime();
  }, []);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushSession();
    };
    const onPageHide = () => flushSession();
    // Reset Session in the pause menu: bank what was typed, then start over
    // with a clean page.
    const onReset = () => {
      flushSession();
      window.location.reload();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('resetSession', onReset);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('resetSession', onReset);
      flushSession();
      resetLiveStats('zen');
      clearTyping();
    };
  }, [flushSession]);

  useEffect(() => {
    const handleStorageError = (e: Event) => {
      const detail = (e as CustomEvent<StorageFailureDetail>).detail;
      if (detail.action === 'write') {
        setStorageWarning('Local storage is disabled or full. Your session will not be saved.');
      }
    };
    const eventName = getStoragePersistenceErrorEvent();
    window.addEventListener(eventName, handleStorageError as EventListener);
    return () => window.removeEventListener(eventName, handleStorageError as EventListener);
  }, []);

  // The countdown restarts whenever the setting changes, so the reset has to
  // happen in the effect that owns the interval.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!flowMinutes || flowMinutes <= 0) {
      setFlowSecondsLeft(null);
      setFlowCompleted(false);
      return;
    }
    const totalSec = Math.round(flowMinutes * 60);
    setFlowSecondsLeft(totalSec);
    setFlowCompleted(false);
    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      const remaining = totalSec - Math.floor((Date.now() - startedAt) / 1000);
      if (remaining <= 0) {
        window.clearInterval(interval);
        setFlowSecondsLeft(0);
        const s = statsRef.current;
        const minutesTyped = s.startedAt ? Math.max(1 / 60, (Date.now() - s.startedAt) / 60000) : 1;
        setFlowSummary({ words: s.words, minutes: flowMinutes, wpm: Math.round((s.chars / 5) / minutesTyped) });
        setFlowCompleted(true);
        flushSession();
        audio.chime();
      } else {
        setFlowSecondsLeft(remaining);
      }
    }, 250);
    flowIntervalRef.current = interval;
    return () => window.clearInterval(interval);
  }, [flowMinutes, flushSession]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!flowCompleted) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFlowCompleted(false);
        updateSettings({ timedFlowMinutes: 0 });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [flowCompleted]);

  useEffect(() => {
    const onFocusTyping = () => inputRef.current?.focus();
    window.addEventListener('focusTyping', onFocusTyping);
    return () => window.removeEventListener('focusTyping', onFocusTyping);
  }, []);

  const pulseInput = useCallback(() => {
    setIsCommitting(true);
    if (commitPulseTimerRef.current !== null) window.clearTimeout(commitPulseTimerRef.current);
    commitPulseTimerRef.current = window.setTimeout(() => {
      setIsCommitting(false);
      commitPulseTimerRef.current = null;
    }, 700);
  }, []);

  const emitBurst = useCallback((x: number, y: number) => {
    const s = settingsRef.current;
    if (s.performanceMode || perfGuardRef.current) return;
    const count = rmRef.current ? 2 : 6;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.2 + Math.random() * 2.5;
      burstsRef.current.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.7,
        r: 1.2 + Math.random() * 1.6,
        alpha: 0.85 + Math.random() * 0.15,
        decay: 0.025 + Math.random() * 0.02,
      });
    }
    if (burstsRef.current.length > 48) burstsRef.current = burstsRef.current.slice(-48);
  }, []);

  /** Where words lift off: just above the writing line. */
  const launchY = useCallback((): number => {
    const rect = inputRef.current?.getBoundingClientRect();
    return rect ? rect.top - 14 : sizeRef.current.height - 200;
  }, []);

  const ensureAnimating = useCallback(() => {
    if (frameRef.current === null && !document.hidden) {
      lastFrameMsRef.current = 0;
      frameRef.current = requestAnimationFrame((t) => animateRef.current?.(t));
    }
  }, []);

  const spawnToken = useCallback((id: number, word: string, delimiter: string) => {
    const { width } = sizeRef.current;
    const s = settingsRef.current;
    const reduced = rmRef.current;
    const sentence = delimiter === '.' || delimiter === '!' || delimiter === '?';
    const comma = delimiter === ',';
    const paragraph = delimiter === '\n';
    const text = sentence || comma ? word + delimiter : word;
    const weight = sentence ? 1.08 : comma ? 0.94 : 1;
    const baseFade = reduced ? Math.max(1.8, (s.fadeSec ?? 4) * 0.6) : (s.fadeSec ?? 4);
    const lifetime = baseFade + text.length * 0.3;
    const amp = reduced ? 0 : (s.driftAmp ?? 6);
    const y = launchY();

    const ctx = canvasRef.current?.getContext('2d');
    let half = text.length * 6;
    if (ctx) {
      ctx.font = `${tokenSize(width)}px ${paletteRef.current.font}`;
      half = ctx.measureText(text).width / 2;
    }
    const pad = Math.min(48, width / 6) + half;
    const clampX = (value: number) => Math.min(Math.max(pad, width - pad), Math.max(pad, value));
    // A word is in the way if it is still near the line and overlaps sideways.
    const blocked = (x: number) => tokensRef.current.some(tk => Math.abs(tk.y - y) < 34 && Math.abs(tk.x - x) < tk.half + half + 14);

    const laneStyle = s.laneStyle ?? 'soft';
    let x = clampX(Math.random() * width);
    if (paragraph) {
      // Align the left edge of the mark with the writing rule.
      const lineLeft = inputRef.current?.getBoundingClientRect().left ?? pad;
      x = lineLeft + half;
    } else if (laneStyle === 'none') {
      for (let tries = 0; tries < 6 && blocked(x); tries++) x = clampX(Math.random() * width);
    } else {
      // Three columns gathered around the writing line rather than spread to
      // the edges of a wide screen, where words used to land out of sight.
      const spread = Math.min(width * 0.27, 300);
      const lanes = [width / 2 - spread, width / 2, width / 2 + spread];
      const jitter = laneStyle === 'tight' ? 16 : 44;
      // Never the lane the previous word took, and prefer one that is clear.
      const order = [0, 1, 2].filter(i => i !== lastLaneRef.current).sort(() => Math.random() - 0.5);
      if (lastLaneRef.current >= 0) order.push(lastLaneRef.current);
      let laneIndex = order[0] ?? 1;
      x = clampX((lanes[laneIndex] ?? width / 2) + (Math.random() * 2 - 1) * jitter);
      for (const candidate of order) {
        const cx = clampX((lanes[candidate] ?? width / 2) + (Math.random() * 2 - 1) * jitter);
        if (!blocked(cx)) {
          laneIndex = candidate;
          x = cx;
          break;
        }
      }
      lastLaneRef.current = laneIndex;
    }

    tokensRef.current.push({
      id,
      text,
      half,
      x,
      y,
      vy: reduced ? 0 : (45 + Math.random() * 35) * (sentence ? 0.73 : comma ? 1.12 : 1),
      swayAmp: paragraph ? 0 : amp,
      swayFreq: 0.6 + Math.random() * 0.6,
      swayPhase: Math.random() * Math.PI * 2,
      maxLifetime: lifetime,
      birth: performance.now(),
      weight,
      opacity: reduced ? 1 : 0,
    });
    const cap = s.performanceMode || perfGuardRef.current ? 80 : maxTokens;
    if (tokensRef.current.length > cap) tokensRef.current = tokensRef.current.slice(-cap);
    return { x, y };
  }, [maxTokens, launchY]);

  const commitWord = useCallback((word: string, delimiter: string) => {
    if (!word) return;
    ensureDraftInitialized();
    const tokenId = tokenIdRef.current++;
    const prefix = continueParagraphRef.current ? paragraphBreak(transcriptRef.current) : '';
    continueParagraphRef.current = false;
    lastCommitRef.current = {
      tokenId, start: transcriptRef.current.length, word, delimiter, prefix, goalDoneAt: goalRef.current?.doneAt ?? 0,
    };
    const s = settingsRef.current;
    const { width, height } = sizeRef.current;
    const cooldown = echoCooldownRef.current ??= new EchoCooldown();
    const echo = width > 0 && height > 0 ? cooldown.take(word, performance.now()) : null;
    const density = Math.max(0.5, Math.min(1.5, s.spawnDensity ?? 1.0));
    let landed: { x: number; y: number } | undefined;
    if (density < 1) {
      if (echo || Math.random() < density) landed = spawnToken(tokenId, word, delimiter);
    } else {
      landed = spawnToken(tokenId, word, delimiter);
      if (Math.random() < density - 1) spawnToken(tokenId, word, delimiter);
    }
    ensureAnimating();
    pulseInput();
    // The scene answers where the word lifts off; a full stop answers louder.
    if (landed && width > 0 && height > 0) {
      const x = landed.x / width;
      const y = landed.y / height;
      if (echo) {
        feel('echo', x, y, echo);
        if (rmRef.current || s.performanceMode || !motionAllowed()) {
          setStillEcho({ x, y });
          window.clearTimeout(stillEchoTimerRef.current);
          stillEchoTimerRef.current = window.setTimeout(() => setStillEcho(null), 720);
        }
      } else feel(/[.!?\n]/.test(delimiter) ? 'sentence' : 'word', x, y);
    }

    transcriptRef.current += prefix + word + delimiter;
    setHasCommitted(true);
    const st = statsRef.current;
    if (!st.startedAt) st.startedAt = Date.now();
    st.words += 1;
    st.chars += word.length;
    const goal = goalRef.current;
    let reachedGoal = false;
    if (goal) {
      goal.words += countWords(word);
      reachedGoal = !goal.doneAt && goal.words >= PROMPT_GOAL_WORDS;
      const patch: Partial<DailyPromptRecord> = { words: goal.words };
      if (reachedGoal) {
        goal.doneAt = patch.doneAt = Date.now();
      }
      writeDailyPromptRecord(goal.dateKey, goal, patch);
      setGoalWords(goal.words);
      if (reachedGoal) {
        setGoalDone(true);
        setGoalJustDone(true);
        setMilestone(null);
        const rect = inputRef.current?.getBoundingClientRect();
        if (rect && width > 0 && height > 0) feel('sentence', rect.right / width, rect.bottom / height);
        audio.chime();
        revealDeepest(goal, transcriptRef.current, promptTextAt(goal.index) ?? '');
      }
    }
    if (!reachedGoal && ZEN_MILESTONES.includes(st.words)) {
      setMilestone({ key: st.words, text: `${st.words.toLocaleString()} words.` });
      // Let the tally agree with the note on the next frame, not a second later.
      lastStatsEmitRef.current = 0;
    }

    markDraftDirty();
  }, [ensureAnimating, ensureDraftInitialized, markDraftDirty, pulseInput, revealDeepest, spawnToken]);

  const setPromptAside = useCallback(() => {
    const goal = goalRef.current;
    const pending = inputRef.current?.value;
    if (goal && pending) {
      commitWord(pending, '');
      setInputValue('');
    }
    const record = writeDailyPromptRecord(daily.dateKey, daily, { dismissed: true });
    setDaily(d => ({ ...d, record: record ?? { index: d.index, words: 0, ...d.record, dismissed: true } }));
    if (goal) {
      goalRef.current = null;
      setGoalWords(null);
      setGoalDone(false);
      setGoalJustDone(false);
      saveDraft();
      const id = activeDraftIdRef.current;
      lastCommitRef.current = null;
      continueParagraphRef.current = false;
      activeDraftIdRef.current = null;
      transcriptRef.current = '';
      draftDirtyRef.current = false;
      setHasCommitted(false);
      setStarted(false);
      void draftStore().then(store => {
        if (activeDraftIdRef.current === null && store.getActiveDraftId() === id) store.setActiveDraftId(null);
      }).catch(flagDraftFailure);
    }
    inputRef.current?.focus();
  }, [commitWord, daily, flagDraftFailure, saveDraft]);

  const finishSitting = useCallback(async () => {
    const line = inputRef.current;
    if (!line || composingRef.current || finishInFlightRef.current) return;
    if (!line.value.trim() && !transcriptRef.current) return;
    finishInFlightRef.current = true;
    setFinishState('saving');
    setStorageWarning(null);
    clearTyping();
    if (line.value) {
      commitWord(line.value, '');
      setInputValue('');
    } else {
      ensureDraftInitialized();
    }

    try {
      const { store, id } = await withDraftTimeout((async () => {
        await draftInitPromiseRef.current;
        const id = activeDraftIdRef.current;
        if (!id) throw new Error('Draft could not be created');
        await saveDraft();
        const store = await draftStore();
        // The archive resolves this ID on open, after the body has committed.
        if (id !== activeDraftIdRef.current) throw new Error('Active draft changed while saving');
        return { store, id };
      })());
      if (!inputRef.current) return;
      store.setActiveDraftId(id);
      if (store.getActiveDraftId() !== id) throw new Error('Could not select saved draft');
      flushSession();
      lastStatsEmitRef.current = Number.NEGATIVE_INFINITY;
      ensureAnimating();
      setFinishState('saved');
      setAnnouncement('Saved');
      if (flowIntervalRef.current !== null) window.clearInterval(flowIntervalRef.current);
      setFlowSecondsLeft(null);
      setFlowCompleted(false);
      finishBeatRef.current = window.setTimeout(() => {
        finishBeatRef.current = null;
        finishInFlightRef.current = false;
        setFinishState(null);
        if (id !== activeDraftIdRef.current || store.getActiveDraftId() !== id) return;
        // The sitting is over. Keep the saved draft selected in the archive.
        activeDraftIdRef.current = null;
        transcriptRef.current = '';
        lastCommitRef.current = null;
        continueParagraphRef.current = false;
        statsRef.current = { words: 0, chars: 0, startedAt: 0, recordedWords: 0, recordedChars: 0, recordedAt: 0 };
        resetLiveStats('zen');
        tokensRef.current = [];
        ensureAnimating();
        goalRef.current = null;
        setGoalWords(null);
        setGoalDone(false);
        setGoalJustDone(false);
        setHasCommitted(false);
        setMilestone(null);
        window.dispatchEvent(new CustomEvent('toggleArchive', { detail: true }));
      }, SAVED_BEAT_MS);
    } catch (err) {
      console.error('[zen] could not finish sitting', err);
      if (activeDraftIdRef.current) draftDirtyRef.current = true;
      setStorageWarning('Could not finish saving your draft. Try Done for now again.');
      setFinishState(null);
      finishInFlightRef.current = false;
    }
  }, [commitWord, ensureAnimating, ensureDraftInitialized, flushSession, saveDraft]);

  useEffect(() => {
    const finish = () => { void finishSitting(); };
    window.addEventListener('zenFinishSitting', finish);
    return () => window.removeEventListener('zenFinishSitting', finish);
  }, [finishSitting]);

  const editLine = useCallback((newValue: string, composing: boolean) => {
    if (finishInFlightRef.current) return;
    const { width } = sizeRef.current;
    markTyping();
    if (newValue.length > inputValue.length) {
      if (!rmRef.current) emitBurst(width / 2 + (Math.random() - 0.5) * 120, launchY() + 30);
      if (!statsRef.current.startedAt) statsRef.current.startedAt = Date.now();
      if (!started) {
        decideReturn();
        setStarted(true);
      }
    }
    const lastChar = newValue[newValue.length - 1];
    const isDelimiter = lastChar && (lastChar === ' ' || /[.,!?;:]/.test(lastChar));
    if (!composing && isDelimiter && newValue.length > 1) {
      commitWord(newValue.slice(0, -1), lastChar);
      setInputValue('');
    } else {
      setInputValue(newValue);
    }
  }, [commitWord, decideReturn, emitBurst, inputValue.length, launchY, started]);

  const takeBackWord = useCallback(() => {
    const last = lastCommitRef.current;
    if (!last || composingRef.current || finishInFlightRef.current) return false;
    const now = performance.now();
    const perf = settingsRef.current.performanceMode || perfGuardRef.current;
    const { width, height } = sizeRef.current;
    const visible = tokensRef.current.some(token => token.id === last.tokenId &&
      now - token.birth < token.maxLifetime * (perf ? 700 : 1000) &&
      token.x + token.half > 0 && token.x - token.half < width &&
      token.y > -tokenSize(width) / 2 && token.y < height);
    if (!visible) return false;
    const earlier = takeBackCommit(transcriptRef.current, last);
    if (earlier === null) return false;

    const rect = inputRef.current?.getBoundingClientRect();
    if (rmRef.current || !rect) {
      tokensRef.current = tokensRef.current.filter(token => token.id !== last.tokenId);
    } else {
      const returning = { at: now, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      tokensRef.current = tokensRef.current.map(token => token.id === last.tokenId ? { ...token, returning } : token);
    }
    lastCommitRef.current = null;
    transcriptRef.current = earlier;
    setHasCommitted(!!earlier);
    continueParagraphRef.current = !!last.prefix;
    const st = statsRef.current;
    st.words -= 1;
    st.chars -= last.word.length;
    lastStatsEmitRef.current = 0;
    const undoneWordCount = st.words + 1;
    setMilestone(current => current?.key === undoneWordCount ? null : current);
    const goal = goalRef.current;
    if (goal) {
      goal.words = countWords(earlier);
      const doneAt = last.goalDoneAt || (goal.words >= PROMPT_GOAL_WORDS ? goal.doneAt : 0);
      const uncompleted = !!goal.doneAt && !doneAt;
      const record = writeDailyPromptRecord(goal.dateKey, goal, {
        words: goal.words, ...(uncompleted ? { doneAt, deepest: undefined } : {}),
      });
      if (uncompleted) {
        goal.reveal?.abort();
        setGoalJustDone(false);
        setDaily(day => ({ ...day, record }));
      }
      goal.doneAt = doneAt;
      setGoalWords(goal.words);
      setGoalDone(!!doneAt);
    }
    markDraftDirty();
    setInputValue(last.word);
    setAnnouncement(`Brought back: ${last.word}`);
    pulseInput();
    ensureAnimating();
    return true;
  }, [ensureAnimating, markDraftDirty, pulseInput]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (composingRef.current || e.nativeEvent.isComposing) return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'Tab' && e.key !== 'Escape') {
      audio.keyDown(e.key, { repeat: e.repeat });
    }
    if (finishInFlightRef.current) return;
    const line = e.currentTarget.value;
    if (e.key === 'Enter' && line) {
      e.preventDefault();
      commitWord(line, '\n');
      setInputValue('');
    }
    const undo = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z';
    if (!line && (e.key === 'Backspace' || undo)) {
      e.preventDefault();
      takeBackWord();
    }
  }, [commitWord, takeBackWord]);

  const handleKeyUp = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    audio.keyUp(e.key);
  }, []);

  // A key pressed with focus elsewhere (the theme button after a mouse pick,
  // say) is written too. Moving focus before the key lands lets the browser
  // type it into the line itself, so the line's own selection, emoji and
  // Backspace all behave as they would there. Only what the line cannot do
  // by itself is done here: the sound, and taking back a drifting word.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const line = inputRef.current;
      if (!line || finishInFlightRef.current || composingRef.current || !isStrayTypingKey(e)) return;
      line.focus();
      audio.keyDown(e.key, { repeat: e.repeat });
      if (e.key === 'Backspace' && !line.value && takeBackWord()) e.preventDefault();
    };
    window.addEventListener('keydown', handler, { capture: true });
    return () => window.removeEventListener('keydown', handler, { capture: true });
  }, [takeBackWord]);

  useEffect(() => {
    const line = inputRef.current;
    if (!line) return;
    const beforeInput = (e: InputEvent) => {
      if (!line.value && !e.isComposing && e.cancelable && e.inputType === 'deleteContentBackward' && takeBackWord()) {
        e.preventDefault();
      }
    };
    line.addEventListener('beforeinput', beforeInput);
    return () => line.removeEventListener('beforeinput', beforeInput);
  }, [takeBackWord]);

  const animate = useCallback((nowMs: number) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    // Motion is scaled by real elapsed time, so a 30 Hz laptop on battery and
    // a 120 Hz display drift the same words the same distance. Long gaps
    // (a hidden tab, a stalled frame) are clamped rather than replayed.
    const dt = lastFrameMsRef.current > 0 ? Math.min(0.1, (nowMs - lastFrameMsRef.current) / 1000) : 1 / 60;
    lastFrameMsRef.current = nowMs;
    const f = dt * 60; // 1 at 60 fps; per-frame constants below were tuned there
    const { width, height, dpr } = sizeRef.current;
    const palette = paletteRef.current;
    const s = settingsRef.current;
    const reduced = rmRef.current;
    const perf = !!s.performanceMode || perfGuardRef.current;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${tokenSize(width)}px ${palette.font}`;

    // The particle and token records are plain mutable structs owned by
    // refs; updating them in place is the whole point of the loop.
    /* eslint-disable react-hooks/immutability */
    if (burstsRef.current.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const kept: Burst[] = [];
      for (const b of burstsRef.current) {
        b.x += b.vx * f;
        b.y += b.vy * f;
        b.vy += 0.04 * f;
        b.alpha -= b.decay * f;
        if (b.alpha > 0.01) {
          ctx.globalAlpha = b.alpha;
          ctx.fillStyle = palette.accent;
          ctx.beginPath();
          ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
          ctx.fill();
          kept.push(b);
        }
      }
      burstsRef.current = kept;
      ctx.restore();
    }

    const tokens = tokensRef.current;
    let kept = 0;
    for (const token of tokens) {
      if (token.returning) {
        const t = Math.max(0, (nowMs - token.returning.at) / TAKE_BACK_MS);
        if (reduced || t >= 1) continue;
        const ease = t * (2 - t);
        ctx.globalAlpha = Math.max(0.4, token.opacity) * (1 - t);
        ctx.fillStyle = palette.text;
        ctx.fillText(token.text, token.x + (token.returning.x - token.x) * ease, token.y + (token.returning.y - token.y) * ease);
        ctx.globalAlpha = 1;
        tokens[kept++] = token;
        continue;
      }
      const age = (nowMs - token.birth) / 1000;
      const threshold = perf ? token.maxLifetime * 0.7 : token.maxLifetime;
      if (age >= threshold) continue;
      const progress = Math.min(1, age / threshold);
      const easeOut = 1 - Math.pow(1 - progress, 2);
      token.y -= token.vy * dt * (1 - easeOut * 0.3);
      if (!reduced && token.swayAmp > 0 && !perf) {
        const primary = Math.sin(age * token.swayFreq * 2 * Math.PI + token.swayPhase) * token.swayAmp;
        const secondary = Math.sin(age * token.swayFreq * 0.55 * Math.PI + token.swayPhase * 1.7) * token.swayAmp * 0.4;
        token.x += (primary + secondary) * dt;
      }
      if (token.y < -50 || token.x < -50 || token.x > width + 50) continue;

      let opacity = 1;
      if (!reduced && age < 0.32) opacity = 1 - Math.pow(1 - age / 0.32, 2);
      else if (progress > 0.6) opacity = Math.pow(1 - (progress - 0.6) / 0.4, 3);
      opacity = Math.max(0, Math.min(1, opacity));
      token.opacity = opacity;

      const entranceT = Math.min(1, age / 0.45);
      let scale = 1;
      if (!reduced) {
        const c1 = 1.70158, c3 = c1 + 1;
        const back = 1 + c3 * Math.pow(entranceT - 1, 3) + c1 * Math.pow(entranceT - 1, 2);
        scale = 0.84 + 0.16 * back;
      }
      const rotation = reduced ? 0 : Math.sin(age * 1.5 + token.swayPhase) * 0.02;

      ctx.save();
      ctx.translate(token.x, token.y);
      ctx.rotate(rotation);
      ctx.scale(scale * token.weight, scale * token.weight);
      const young = age < 0.6 && !perf;
      if (young) {
        const glow = opacity * (1 - Math.min(1, age / 0.45) * 0.55);
        ctx.globalAlpha = opacity;
        ctx.shadowColor = palette.accent;
        ctx.shadowBlur = 10 + glow * 22;
        ctx.fillStyle = palette.accent;
        ctx.fillText(token.text, 0, 0);
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = opacity * 0.92;
      ctx.fillStyle = palette.text;
      ctx.fillText(token.text, 0, 0);
      ctx.restore();
      tokens[kept++] = token;
    }
    tokens.length = kept;
    /* eslint-enable react-hooks/immutability */

    // Breathing ring: a slow 4s in, 4s out.
    if (s.breath && !reduced && !perf) {
      const period = 8000;
      const t = (nowMs % period) / period;
      const phase = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 - Math.PI / 2);
      const radius = Math.min(width, height) * (0.14 + 0.1 * phase);
      ctx.save();
      ctx.globalAlpha = 0.14 + 0.1 * phase;
      ctx.strokeStyle = palette.accent2;
      ctx.lineWidth = 1.5;
      ctx.shadowColor = palette.accent2;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(width / 2, height * 0.42, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (nowMs - lastStatsEmitRef.current >= 1000) {
      const st = statsRef.current;
      const elapsed = st.startedAt ? (Date.now() - st.startedAt) / 1000 : 0;
      const minutes = elapsed / 60;
      const wpm = minutes > 0.05 ? Math.round((st.chars / 5) / minutes) : 0;
      publishLiveStats('zen', { words: st.words, chars: st.chars, time: Math.floor(elapsed), wpm, startedAt: st.startedAt });
      lastStatsEmitRef.current = nowMs;
    }

    // Frame-rate guard
    const frames = frameTimesRef.current;
    frames.push(nowMs);
    if (frames.length > 120) frames.shift();
    if (frames.length > 30) {
      const first = frames[0] ?? nowMs;
      const avgFps = (frames.length - 1) * 1000 / Math.max(1, nowMs - first);
      if (avgFps < 50 && !perfGuardRef.current) perfGuardRef.current = true;
      else if (avgFps > 57 && perfGuardRef.current) perfGuardRef.current = false;
    }

    // Idle: nothing to draw and nothing pending, so stop asking for frames.
    const idle = tokensRef.current.length === 0 && burstsRef.current.length === 0 && !s.breath;
    if (!document.hidden && !idle) {
      frameRef.current = requestAnimationFrame((t) => animateRef.current?.(t));
    } else {
      frameRef.current = null;
    }
  }, []);

  useEffect(() => { animateRef.current = animate; }, [animate]);

  useEffect(() => {
    // Wake the loop whenever there is something new to draw.
    const id = window.setInterval(() => {
      const s = settingsRef.current;
      if (tokensRef.current.length || burstsRef.current.length || s.breath) ensureAnimating();
      // Keep the stats bar ticking while the clock runs, even when nothing moves.
      const st = statsRef.current;
      if (st.startedAt && frameRef.current === null) {
        const elapsed = (Date.now() - st.startedAt) / 1000;
        const minutes = elapsed / 60;
        publishLiveStats('zen', { words: st.words, chars: st.chars, time: Math.floor(elapsed), wpm: minutes > 0.05 ? Math.round((st.chars / 5) / minutes) : 0, startedAt: st.startedAt });
      }
    }, 1000);
    const onVisibility = () => {
      if (document.hidden && frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      } else {
        ensureAnimating();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [ensureAnimating]);

  useEffect(() => {
    if (inputValue.length) ensureAnimating();
  }, [inputValue, ensureAnimating]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = window.innerWidth;
      const height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      sizeRef.current = { width, height, dpr };
      ensureAnimating();
    };
    resize();
    let timer: number | null = null;
    const debounced = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(resize, 120);
    };
    window.addEventListener('resize', debounced);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('resize', debounced);
    };
  }, [ensureAnimating]);

  useEffect(() => {
    inputRef.current?.focus();
    const releaseReady = markInteractiveReady('typing');
    return () => {
      releaseReady();
      if (commitPulseTimerRef.current !== null) window.clearTimeout(commitPulseTimerRef.current);
      if (finishBeatRef.current !== null) window.clearTimeout(finishBeatRef.current);
      window.clearTimeout(stillEchoTimerRef.current);
    };
  }, []);

  // Everything that sits by the writing line follows it above the keyboard.
  const stageStyle = keyboardInset > 0 ? ({ '--zen-line-bottom': `${keyboardInset + 56}px` } as React.CSSProperties) : undefined;

  const deepest = goalDone && settings.deepestWord ? daily.record?.deepest : undefined;
  const promptDismissed = !!daily.record?.dismissed;
  const offerPrompt = returnDraft === null && !promptAttached && !started && !finishState;
  const showPromptOffer = offerPrompt && !promptDismissed && !daily.record?.draftId;
  const showPromptReopen = offerPrompt && (promptDismissed || !!daily.record?.draftId);
  const dailyState = promptAttached ? (goalDone ? 'done' : 'writing') : showPromptOffer ? 'offer' : undefined;
  const returnWords = returnDraft ? countWords(returnDraft.body) : 0;
  const returnTitle = returnDraft?.title?.trim() || 'Untitled';

  return (
    <div className="zen-stage" style={stageStyle} data-daily={dailyState}>
      {stillEcho && (
        <span className="zen-echo-still" style={{ left: `${stillEcho.x * 100}%`, top: `${stillEcho.y * 100}%` }} aria-hidden="true" />
      )}
      <canvas ref={canvasRef} className="zen-canvas" aria-hidden="true" />

      <p className="sr-only" aria-live="polite">{announcement}</p>

      {(finishState || hasCommitted || inputValue.trim()) && (
        <button
          type="button"
          className="zen-action zen-finish"
          aria-disabled={finishState !== null || undefined}
          onClick={() => window.dispatchEvent(new Event('zenFinishSitting'))}
        >
          {finishState === 'saved' ? 'Saved' : finishState === 'saving' ? 'Saving…' : 'Done for now'}
        </button>
      )}

      {promptAttached && (
        <div className="daily-prompt">
          <p className="daily-prompt-text">{daily.text}</p>
          <div className="zen-prompt-completion">
            <div role="status">{goalJustDone && <p>{PROMPT_GOAL_WORDS} words on {promptIsPast ? 'this' : "today's"} prompt.</p>}</div>
            <div aria-live="polite">{deepest && <DeepestWordNote key={deepest.word} {...deepest} today={!promptIsPast} />}</div>
          </div>
          <p className="daily-prompt-meta">
            {goalDone && <span>{promptIsPast ? "Today's prompt is ready." : "Tomorrow's prompt arrives at midnight."}</span>}
            <button type="button" className="daily-prompt-action" onClick={setPromptAside}
              aria-label={promptIsPast ? 'Set this prompt aside' : "Set today's prompt aside"}>
              Set aside
            </button>
          </p>
        </div>
      )}

      {storageWarning && (
        <div className="notice notice-warn" role="alert">
          <p>{storageWarning}</p>
          <button type="button" className="notice-close" onClick={() => setStorageWarning(null)} aria-label="Dismiss warning">
            <IconClose />
          </button>
        </div>
      )}

      {milestone !== null && (
        <p
          key={milestone.key}
          className="zen-milestone"
          role="status"
          onAnimationEnd={() => setMilestone(null)}
        >
          {milestone.text}
        </p>
      )}

      {flowSecondsLeft !== null && !flowCompleted && (
        <div className="flow-timer" data-flow-countdown role="timer" aria-label="Time remaining">
          {Math.floor(flowSecondsLeft / 60)}:{(flowSecondsLeft % 60).toString().padStart(2, '0')}
        </div>
      )}

      {/* On the body, because the stage is its own layer below the masthead. */}
      {flowCompleted && flowSummary && createPortal(
        <div className="overlay-backdrop" role="dialog" aria-modal="true" aria-labelledby="flow-complete-title">
          <div className="overlay-card sheet">
            <h2 id="flow-complete-title" className="sheet-title">Time is up</h2>
            <p className="sheet-lede">Rest your hands. What you wrote is saved in your drafts.</p>
            <dl className="result-figures result-figures-sm">
              <div>
                <dt>Words</dt>
                <dd>{flowSummary.words}</dd>
              </div>
              <div>
                <dt>{flowSummary.minutes === 1 ? 'Minute' : 'Minutes'}</dt>
                <dd>{flowSummary.minutes}</dd>
              </div>
              {settings.showStats && (
                <div>
                  <dt>Words a minute</dt>
                  <dd>{flowSummary.wpm}</dd>
                </div>
              )}
            </dl>
            <div className="sheet-foot">
              <div className="sheet-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setFlowCompleted(false);
                    updateSettings({ timedFlowMinutes: 0 });
                    inputRef.current?.focus();
                  }}
                >
                  Keep writing
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  // Initial focus into a modal dialog is required practice.
                  // eslint-disable-next-line jsx-a11y-x/no-autofocus
                  autoFocus
                  onClick={() => {
                    setFlowCompleted(false);
                    // Same length again: nudge the setting so the effect restarts.
                    const minutes = getSettings().timedFlowMinutes ?? 0;
                    updateSettings({ timedFlowMinutes: 0 });
                    window.setTimeout(() => updateSettings({ timedFlowMinutes: minutes || 5 }), 0);
                    inputRef.current?.focus();
                  }}
                >
                  Go again
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {returnDraft && (
        <div className="zen-return" role="group" aria-label="Return to a draft">
          <button type="button" className="zen-action zen-continue" onClick={continueDraft} title={returnTitle}>
            Continue <span>{returnTitle}</span> ({returnWords.toLocaleString()} {returnWords === 1 ? 'word' : 'words'})
          </button>
          <button type="button" className="zen-action" onClick={startBlank}>Start blank</button>
        </div>
      )}

      {showPromptOffer && (
        <div className="daily-offer" role="group" aria-label="Today's prompt">
          <p className="daily-offer-text">
            <span className="daily-offer-day">Today</span> {daily.text}
          </p>
          <div className="daily-offer-actions">
            <button type="button" className="daily-prompt-action" onClick={choosePrompt}>
              Write to this
            </button>
            <button type="button" className="daily-prompt-action" onClick={setPromptAside}>
              Not today
            </button>
          </div>
        </div>
      )}

      {showPromptReopen && (
        <div className="daily-offer daily-offer-closed">
          <button
            type="button"
            className="daily-prompt-action"
            onClick={reopenPrompt}
          >
            {daily.record?.draftId ? "Continue today's prompt" : "Today's prompt"}
          </button>
        </div>
      )}

      {promptAttached && (
        <div
          className="daily-goal"
          role="progressbar"
          aria-label="Prompt word goal"
          aria-valuemin={0}
          aria-valuemax={PROMPT_GOAL_WORDS}
          aria-valuenow={Math.min(PROMPT_GOAL_WORDS, goalWords)}
          data-done={goalDone ? 'true' : undefined}
          data-just-done={goalJustDone ? 'true' : undefined}
        >
          <i aria-hidden="true" style={{ transform: `scaleX(${Math.min(1, goalWords / PROMPT_GOAL_WORDS)})` }} />
          <span className="daily-goal-count">
            {goalDone ? `${goalWords} words` : `${goalWords} of ${PROMPT_GOAL_WORDS} words`}
          </span>
        </div>
      )}

      <input
        ref={inputRef}
        type="text"
        aria-label="Free-flow typing input"
        value={inputValue}
        data-typing-surface="zen"
        data-typing={isCommitting ? 'true' : undefined}
        className="zen-line"
        placeholder="Start writing…"
        readOnly={finishState !== null}
        onChange={e => editLine(e.currentTarget.value, composingRef.current || (e.nativeEvent as InputEvent).isComposing)}
        onCompositionStart={() => { composingRef.current = true; }}
        onCompositionEnd={e => {
          composingRef.current = false;
          editLine(e.currentTarget.value, false);
        }}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="enter"
      />
    </div>
  );
};

export default ZenCanvas;
