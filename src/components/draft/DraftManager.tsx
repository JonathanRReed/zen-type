import React, { useState, useEffect, useCallback, useRef, useMemo, useLayoutEffect } from 'react';
import '../../styles/drafts.css';
import {
  getAllDrafts,
  createDraft,
  updateDraft,
  updateDraftBody,
  deleteDrafts,
  addSnapshot,
  restoreSnapshot,
  getDraftPrefs,
  saveDraftPrefs,
  setActiveDraftId,
  getActiveDraftId,
  type Draft,
  type DraftPrefs,
} from '../../lib/draftStore';
import { computeTextMetrics, extractOutline, getKeywordFrequencies, findInText, getDraftPreview, extractRecentLinesWithOffsets, type SearchMatch } from '../../lib/textMetrics';
import { downloadLocalFile, LOCAL_UNDO_MS } from '../../utils/backup';
import { deepestWordsByDraft } from '../../utils/dailyPrompt';
import { useSettings } from '../../hooks/useSettings';
import DeepestWordNote from '../DeepestWordNote';
import { checkGrammar } from '../../lib/grammar';
import Editor from './Editor';
import ToolsPanel from './ToolsPanel';
import ResizableOutline from './ResizableOutline';
import CommandPalette, { type DraftLine } from './CommandPalette';
import SearchBox from './SearchBox';
import VersionHistory from './VersionHistory';
import Scratchpad from './Scratchpad';
import { IconCheck, IconClose, IconCopy, IconDownload, IconHistory, IconPlus, IconSearch, IconSliders } from '../icons';

type PendingSave = { body: string };
type DraftRemoval = { ids: Set<string>; previous: Draft | null; replacement: string | undefined; activeId: string | null; nextActiveId: string | null };

interface DraftManagerProps {
  isOpen: boolean;
  onClose: () => void;
}

const DraftManager: React.FC<DraftManagerProps> = ({ isOpen, onClose }) => {
  const { deepestWord } = useSettings();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [currentDraft, setCurrentDraft] = useState<Draft | null>(null);
  const [prefs, setPrefs] = useState<DraftPrefs>(() => getDraftPrefs());
  const [toolsPanelOpen, setToolsPanelOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [currentSearchIndex, setCurrentSearchIndex] = useState(0);
  const [newTagInput, setNewTagInput] = useState('');
  const [copyStatus, setCopyStatus] = useState<'idle' | 'pending' | 'copied' | 'failed'>('idle');
  const [exported, setExported] = useState<'all' | 'draft' | null>(null);
  const [creating, setCreating] = useState(false);
  const [newDraftId, setNewDraftId] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [persistError, setPersistError] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [removal, setRemoval] = useState<DraftRemoval | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [snapshotting, setSnapshotting] = useState(false);

  const savesRef = useRef(new Map<string, PendingSave>());
  const removalRef = useRef<DraftRemoval | null>(null);
  const removalTimer = useRef<number | undefined>(undefined);
  const currentDraftRef = useRef<Draft | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const listScroll = useRef(0);
  const screenScroll = useRef(0);
  const lastSnapshotRef = useRef<string | undefined>(undefined);
  const feedbackTimer = useRef<number | undefined>(undefined);
  const copyAttempt = useRef(0);
  const newTitleRef = useRef<HTMLInputElement>(null);

  const flagPersistError = useCallback(() => {
    setPersistError('Could not save this draft to browser storage. Your text is still here to copy or download.');
  }, []);

  const selectDraft = useCallback((draft: Draft | null) => {
    currentDraftRef.current = draft;
    setCurrentDraft(draft);
    lastSnapshotRef.current = draft?.snapshots.at(-1)?.body ?? draft?.body;
    setCurrentSearchIndex(0);
    setNewTagInput('');
    setCopyStatus('idle');
    setExported(null);
    copyAttempt.current += 1;
  }, []);

  // Snapshot edits and background refreshes need the latest editor state.
  useEffect(() => {
    currentDraftRef.current = currentDraft;
  }, [currentDraft]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    let reading = false;
    let initial = true;
    let available = true;
    const refresh = async () => {
      if (reading || !available) return;
      reading = true;
      try {
        const readingId = currentDraftRef.current?.id;
        const stored = await getAllDrafts();
        if (!active) return;
        const all = stored.map(draft => {
          const pending = savesRef.current.get(draft.id);
          return pending ? { ...draft, body: pending.body } : draft;
        });
        setDrafts(all);
        const current = currentDraftRef.current;
        const currentId = current?.id;
        if (initial) {
          const available = all.filter(draft => !removalRef.current?.ids.has(draft.id));
          const selected = available.find(draft => draft.id === currentId)
            ?? available.find(draft => draft.id === getActiveDraftId())
            ?? available[0];
          if (selected?.id === currentId && selected) setCurrentDraft(selected);
          else selectDraft(selected ?? null);
          setPrefs(getDraftPrefs());
        } else if (current && current.id === readingId && !all.some(draft => draft.id === current.id)) {
          // Another tab may finish deleting just after our write succeeds.
          // Keep the editor open without recreating the deleted draft.
          if (!savesRef.current.has(current.id)) {
            savesRef.current.set(current.id, { body: current.body });
            flagPersistError();
          }
        } else if (currentId && currentId === getActiveDraftId() && !savesRef.current.has(currentId)) {
          // Only sync the draft Zen is writing. Keep local text that could
          // not be saved in preference to the older version from storage.
          const updated = all.find(draft => draft.id === currentId);
          if (updated && updated.body !== current?.body) setCurrentDraft(updated);
        }
        initial = false;
        setLoadState('ready');
      } catch {
        available = false;
        if (active) setLoadState('failed');
      } finally {
        reading = false;
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 2000);
    return () => { active = false; window.clearInterval(interval); };
  }, [isOpen, loadAttempt, selectDraft, flagPersistError]);

  const visibleDrafts = useMemo(
    () => removal ? drafts.filter(draft => !removal.ids.has(draft.id)) : drafts,
    [drafts, removal],
  );

  useLayoutEffect(() => {
    if (isOpen && listRef.current) listRef.current.scrollTop = listScroll.current;
  }, [isOpen, visibleDrafts.length]);

  useLayoutEffect(() => {
    if (isOpen && overlayRef.current) overlayRef.current.scrollTop = screenScroll.current;
  }, [isOpen]);

  useEffect(() => () => {
    window.clearTimeout(removalTimer.current);
    window.clearTimeout(feedbackTimer.current);
  }, []);

  // Focus choreography for the full-screen overlay: move focus in on open
  // (the draft title when it has rendered), contain Tab while open, lock
  // background scroll, and hand focus back to the opener on close.
  useEffect(() => {
    if (!isOpen) return;
    const overlay = overlayRef.current;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const title = overlay?.querySelector<HTMLInputElement>('input[aria-label="Draft title"]');
      if (title) title.focus({ preventScroll: true });
      else overlay?.focus({ preventScroll: true });
    }, 0);

    const FOCUSABLE = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');

    const onKeyDown = (e: KeyboardEvent) => {
      // A sheet open on top (tools, history) traps Tab itself and has already
      // moved focus; do not move it a second time.
      if (e.key !== 'Tab' || !overlay || e.defaultPrevented) return;
      const items = Array.from(overlay.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter(el => el.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    overlay?.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      overlay?.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (
        previouslyFocused &&
        previouslyFocused.isConnected &&
        previouslyFocused !== document.body &&
        previouslyFocused !== document.documentElement
      ) {
        previouslyFocused.focus();
      }
    };
  }, [isOpen]);

  const persistBody = useCallback(async (id: string, pending: PendingSave) => {
    try {
      await updateDraftBody(id, pending.body);
      if (savesRef.current.get(id) === pending) savesRef.current.delete(id);
    } catch {
      if (savesRef.current.get(id) === pending) flagPersistError();
    }
  }, [flagPersistError]);

  const handleBodyChange = useCallback((body: string) => {
    if (!currentDraft) return;
    const { id } = currentDraft;
    setCurrentDraft(prev => prev ? { ...prev, body } : null);
    setDrafts(prev => prev.map(draft => draft.id === id ? { ...draft, body } : draft));
    setPersistError(null);
    setCopyStatus('idle');
    setExported(null);
    copyAttempt.current += 1;
    // Start the IndexedDB write now. A reload cancels delayed saves.
    const pending = { body };
    savesRef.current.set(id, pending);
    void persistBody(id, pending);
  }, [currentDraft, persistBody]);

  const handleCreateDraft = async () => {
    if (creating) return;
    setCreating(true);
    setPersistError(null);
    try {
      const draft = await createDraft('');
      setDrafts(prev => [draft, ...prev.filter(item => item.id !== draft.id)]);
      selectDraft(draft);
      setActiveDraftId(draft.id);
      setNewDraftId(draft.id);
      listScroll.current = 0;
      if (listRef.current) listRef.current.scrollTop = 0;
      window.requestAnimationFrame(() => newTitleRef.current?.focus());
    } catch {
      setPersistError('Could not create a draft. Check browser storage and try again.');
    } finally {
      setCreating(false);
    }
  };

  const showExported = (where: 'all' | 'draft') => {
    window.clearTimeout(feedbackTimer.current);
    setExported(where);
    feedbackTimer.current = window.setTimeout(() => setExported(null), 2000);
  };

  const handleExportAll = () => {
    if (!visibleDrafts.length) return;
    try {
      downloadLocalFile(JSON.stringify(visibleDrafts, null, 2), `zen-drafts-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
      showExported('all');
    } catch {
      setPersistError('Could not export drafts. Try again.');
    }
  };

  const handleCopyDraft = async () => {
    if (!currentDraft || copyStatus === 'pending') return;
    const attempt = ++copyAttempt.current;
    setCopyStatus('pending');
    let timer: number | undefined;
    try {
      await Promise.race([
        navigator.clipboard.writeText(currentDraft.body),
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => reject(new Error('Clipboard timed out.')), 3000);
        }),
      ]);
      if (attempt === copyAttempt.current) setCopyStatus('copied');
    } catch {
      if (attempt === copyAttempt.current) setCopyStatus('failed');
    } finally {
      window.clearTimeout(timer);
    }
  };

  const handleExportDraft = () => {
    if (!currentDraft) return;
    const safeTitle = (currentDraft.title || 'draft').replace(/[^a-z0-9]/gi, '_').toLowerCase();
    try {
      downloadLocalFile(currentDraft.body, `${safeTitle}.md`, 'text/markdown;charset=utf-8');
      showExported('draft');
    } catch {
      setPersistError('Could not export this draft. Try again.');
    }
  };

  const revealRemovedDrafts = (pending: DraftRemoval) => {
    removalRef.current = null;
    setRemoval(null);
    if (pending.previous && currentDraftRef.current?.id === pending.replacement) {
      selectDraft(pending.previous);
    }
    if (pending.activeId !== pending.nextActiveId && getActiveDraftId() === pending.nextActiveId) {
      setActiveDraftId(pending.activeId);
    }
  };

  const focusUndo = useCallback((button: HTMLButtonElement | null) => {
    button?.focus({ preventScroll: true });
  }, []);

  const handleRemove = (ids: string[]) => {
    if (!ids.length || removalRef.current) return;
    const removing = new Set(ids);
    const previous = currentDraft && removing.has(currentDraft.id) ? currentDraft : null;
    const replacement = previous ? drafts.find(draft => !removing.has(draft.id)) : currentDraft;
    const activeId = getActiveDraftId();
    const nextActiveId = activeId && removing.has(activeId) ? replacement?.id ?? null : activeId;
    const pending = { ids: removing, previous, replacement: replacement?.id, activeId, nextActiveId };
    removalRef.current = pending;
    setRemoval(pending);
    setDraftNote('');
    if (previous) selectDraft(replacement ?? null);
    if (activeId !== nextActiveId) setActiveDraftId(nextActiveId);
    removalTimer.current = window.setTimeout(async () => {
      setDeleting(true);
      try {
        await deleteDrafts(ids);
        for (const id of ids) {
          savesRef.current.delete(id);
        }
        setDrafts(prev => prev.filter(draft => !removing.has(draft.id)));
        removalRef.current = null;
        setRemoval(null);
        setDraftNote(ids.length === 1 ? 'Draft deleted.' : 'Drafts deleted.');
      } catch {
        revealRemovedDrafts(pending);
        setPersistError('Could not delete drafts. Try again.');
      } finally {
        setDeleting(false);
      }
    }, LOCAL_UNDO_MS);
  };

  const saveSnapshot = useCallback(async (draft: Draft, manual: boolean) => {
    if (manual) {
      setSnapshotting(true);
      setDraftNote('Saving version…');
    }
    try {
      const saved = await addSnapshot(draft.id, draft.body);
      if (currentDraftRef.current?.id === draft.id) {
        lastSnapshotRef.current = draft.body;
        setCurrentDraft(prev => prev?.id === draft.id ? { ...prev, snapshots: saved.snapshots } : prev);
      }
      if (manual) setDraftNote('Version saved.');
    } catch {
      setDraftNote('');
      setPersistError('Could not save a version. The draft is still open.');
    } finally {
      if (manual) setSnapshotting(false);
    }
  }, []);

  const currentDraftId = currentDraft?.id;
  useEffect(() => {
    if (!isOpen || !currentDraftId) return;
    const timer = window.setInterval(() => {
      const draft = currentDraftRef.current;
      if (draft?.id === currentDraftId && draft.body !== lastSnapshotRef.current) void saveSnapshot(draft, false);
    }, 120000);
    return () => window.clearInterval(timer);
  }, [isOpen, currentDraftId, saveSnapshot]);

  const handleManualSnapshot = useCallback(() => {
    const draft = currentDraftRef.current;
    if (draft && !snapshotting) void saveSnapshot(draft, true);
  }, [saveSnapshot, snapshotting]);

  const handlePrefsChange = useCallback((updates: Partial<DraftPrefs>) => {
    setPrefs(prev => ({ ...prev, ...updates }));
    if (!saveDraftPrefs(updates)) setPersistError('Writing tools changed for this page. Browser storage could not save them.');
  }, []);

  // Derived text work is keyed on the body, not on `currentDraft`. Changing
  // the title, tags, scratchpad, snapshots or sync timestamps makes a new
  // draft object, and none of that should re-run metrics, grammar checks,
  // outline extraction, keyword counts or search over unchanged text.
  const draftBody = currentDraft?.body;

  const metrics = useMemo(() => {
    return draftBody !== undefined ? computeTextMetrics(draftBody) : null;
  }, [draftBody]);

  const outline = useMemo(() => {
    return draftBody && (prefs.outline || (commandPaletteOpen && prefs.quickJump)) ? extractOutline(draftBody) : [];
  }, [draftBody, prefs.outline, prefs.quickJump, commandPaletteOpen]);

  const grammarIssues = useMemo(() => {
    return draftBody && prefs.grammar ? checkGrammar(draftBody) : [];
  }, [draftBody, prefs.grammar]);

  const keywordFrequencies = useMemo(() => {
    return draftBody && prefs.keywordHighlighter ? getKeywordFrequencies(draftBody) : [];
  }, [draftBody, prefs.keywordHighlighter]);

  const highlightedWords = useMemo(() => new Set(keywordFrequencies.map(kf => kf.word)), [keywordFrequencies]);

  const searchMatches = useMemo(() => {
    if (!draftBody || !searchQuery.trim()) return [];
    return findInText(draftBody, searchQuery.trim(), searchCaseSensitive);
  }, [draftBody, searchQuery, searchCaseSensitive]);

  const handleSearch = useCallback((query: string, caseSensitive: boolean) => {
    setSearchQuery(query);
    setSearchCaseSensitive(caseSensitive);
    setCurrentSearchIndex(0);
  }, []);

  const handleNextMatch = useCallback(() => {
    setCurrentSearchIndex(prev => (prev + 1) % Math.max(1, searchMatches.length));
  }, [searchMatches.length]);

  const handlePreviousMatch = useCallback(() => {
    setCurrentSearchIndex(prev => (prev - 1 + searchMatches.length) % Math.max(1, searchMatches.length));
  }, [searchMatches.length]);

  const handleJumpTo = useCallback((index: number) => {
    window.dispatchEvent(new CustomEvent('draftJumpTo', { detail: { index } }));
  }, []);

  const handleRestoreSnapshot = useCallback(async (snapshotId: string) => {
    if (!currentDraft) return;
    const { id, body } = currentDraft;
    const pending = savesRef.current.get(id);
    try {
      const restored = await restoreSnapshot(id, snapshotId, body);
      if (pending && savesRef.current.get(id) === pending) savesRef.current.delete(id);
      if (currentDraftRef.current?.id === id) {
        setCurrentDraft(restored);
        lastSnapshotRef.current = restored.body;
      }
      setDrafts(prev => prev.map(draft => draft.id === id ? restored : draft));
      setDraftNote('Version restored. Your previous text is in history.');
    } catch (error) {
      if (pending && savesRef.current.get(id) === pending) void persistBody(id, pending);
      throw error;
    }
  }, [currentDraft, persistBody]);

  const handleTitleChange = useCallback((title: string) => {
    if (!currentDraft) return;
    setCurrentDraft(prev => prev ? { ...prev, title } : null);
    setDrafts(prev => prev.map(draft => draft.id === currentDraft.id ? { ...draft, title } : draft));
    if (title.trim()) setNewDraftId(null);
    updateDraft(currentDraft.id, { title }).catch(() => flagPersistError());
  }, [currentDraft, flagPersistError]);

  const handleAddTag = useCallback(() => {
    if (!currentDraft || !newTagInput.trim()) return;
    const tag = newTagInput.trim();
    if (currentDraft.tags.includes(tag)) {
      setDraftNote(`“${tag}” is already a tag.`);
      return;
    }
    const newTags = [...currentDraft.tags, tag];
    setDraftNote('');
    setCurrentDraft(prev => prev ? { ...prev, tags: newTags } : null);
    setDrafts(prev => prev.map(draft => draft.id === currentDraft.id ? { ...draft, tags: newTags } : draft));
    updateDraft(currentDraft.id, { tags: newTags }).catch(() => flagPersistError());
    setNewTagInput('');
  }, [currentDraft, newTagInput, flagPersistError]);

  const handleRemoveTag = useCallback((tag: string) => {
    if (!currentDraft) return;
    const newTags = currentDraft.tags.filter(t => t !== tag);
    setCurrentDraft(prev => prev ? { ...prev, tags: newTags } : null);
    setDrafts(prev => prev.map(draft => draft.id === currentDraft.id ? { ...draft, tags: newTags } : draft));
    updateDraft(currentDraft.id, { tags: newTags }).catch(() => flagPersistError());
  }, [currentDraft, flagPersistError]);

  const handleScratchpadChange = useCallback((scratchpad: string) => {
    if (!currentDraft) return;
    setCurrentDraft(prev => prev ? { ...prev, scratchpad } : null);
    setDrafts(prev => prev.map(draft => draft.id === currentDraft.id ? { ...draft, scratchpad } : draft));
    updateDraft(currentDraft.id, { scratchpad }).catch(() => flagPersistError());
  }, [currentDraft, flagPersistError]);

  // Only needed while the jump palette is open, so a closed palette costs
  // nothing per keystroke. Each line keeps its real offset in the draft.
  const recentLines = useMemo<DraftLine[]>(() => {
    if (!draftBody || !commandPaletteOpen || !prefs.quickJump) return [];
    return extractRecentLinesWithOffsets(draftBody);
  }, [draftBody, commandPaletteOpen, prefs.quickJump]);

  const closeTools = useCallback(() => setToolsPanelOpen(false), []);
  const closeHistory = useCallback(() => setVersionHistoryOpen(false), []);
  const closeCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);

  // Closing the find bar hands the page back with the current match
  // selected, so you land where you were looking.
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    const match = searchMatches[Math.min(currentSearchIndex, searchMatches.length - 1)];
    if (match) {
      window.dispatchEvent(new CustomEvent('draftJumpTo', { detail: { index: match.index, length: match.length } }));
    } else {
      overlayRef.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Draft editor"]')?.focus();
    }
  }, [searchMatches, currentSearchIndex]);

  useEffect(() => {
    if (!isOpen) return undefined;
    
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;

      if (e.key === 'Escape') {
        // Escape closes the topmost thing: the jump palette, version history,
        // the tools, the find bar, and only then the drafts screen. Stop the
        // event either way: the page-level Escape handler would otherwise
        // open the pause menu on top of the still-open screen. (The palette
        // and find bar used to be left to close themselves, which only worked
        // while their own field had focus; anywhere else Escape did nothing.)
        e.preventDefault();
        e.stopImmediatePropagation();
        if (commandPaletteOpen) {
          closeCommandPalette();
        } else if (versionHistoryOpen) {
          setVersionHistoryOpen(false);
        } else if (toolsPanelOpen) {
          setToolsPanelOpen(false);
        } else if (searchOpen) {
          closeSearch();
        } else {
          onClose();
        }
        return;
      }

      if (e.key === 't' && !mod && !e.shiftKey && !e.altKey) {
        const target = e.target as HTMLElement;
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault();
          setToolsPanelOpen(prev => !prev);
        }
      }

      if (mod && e.key === 'k' && prefs.quickJump) {
        e.preventDefault();
        setCommandPaletteOpen(true);
      }

      if (mod && e.key === 'f' && prefs.search) {
        e.preventDefault();
        if (searchOpen) closeSearch();
        else setSearchOpen(true);
      }

      if (mod && e.key === '1') {
        e.preventDefault();
        handlePrefsChange({ outline: !prefs.outline });
      }

      if (mod && e.key === '2') {
        e.preventDefault();
        handlePrefsChange({ scratchpad: !prefs.scratchpad });
      }

      if (mod && e.key === 's') {
        e.preventDefault();
        handleManualSnapshot();
      }
    };

    // Capture phase: the page-level Escape handler is bound on `document`, so a
    // bubble-phase listener here would run after it and could not stop the
    // pause menu from opening behind the overlay.
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, handleManualSnapshot, commandPaletteOpen, searchOpen, versionHistoryOpen, toolsPanelOpen, onClose, closeSearch, closeCommandPalette, prefs.quickJump, prefs.search, prefs.outline, prefs.scratchpad, handlePrefsChange]);


  if (!isOpen) return null;

  const deepestByDraft = isOpen && deepestWord ? deepestWordsByDraft() : undefined;
  const activeDeepest = currentDraft && deepestByDraft?.get(currentDraft.id);

  const listDate = (ts: number) => {
    const d = new Date(ts);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    const day = d.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
    const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return `${day}, ${time}`;
  };

  const showNotes = (prefs.grammar && grammarIssues.length > 0) || (prefs.keywordHighlighter && keywordFrequencies.length > 0);

  return (
    <div ref={overlayRef} tabIndex={-1} className="drafts-screen" onScroll={event => { screenScroll.current = event.currentTarget.scrollTop; }} role="dialog" aria-modal="true" aria-labelledby="drafts-title">
      <div className="drafts-layout">
        <div className="drafts-side">
          <div className="drafts-side-head">
            <h2 id="drafts-title" className="drafts-side-title">Notes and drafts</h2>
            <button type="button" className="sheet-close" onClick={onClose} aria-label="Close notes and drafts">
              <IconClose />
            </button>
          </div>

          <button type="button" className="btn btn-outline btn-block drafts-new" disabled={creating || loadState !== 'ready'} onClick={handleCreateDraft}>
            <IconPlus />
            {creating ? 'Creating…' : 'New draft'}
          </button>

          {loadState === 'loading' && <p className="drafts-empty" role="status">Loading drafts…</p>}
          {loadState === 'failed' && (
            <div className="drafts-empty">
              <p role="alert">Could not read drafts from browser storage.</p>
              <button type="button" className="btn btn-outline" onClick={() => {
                setLoadState('loading');
                setLoadAttempt(attempt => attempt + 1);
              }}>Retry loading drafts</button>
            </div>
          )}
          {visibleDrafts.length > 0 && (
            <ul ref={listRef} className="drafts-list" aria-label="Drafts" onScroll={event => { listScroll.current = event.currentTarget.scrollTop; }}>
              {visibleDrafts.map(draft => {
                const isActive = currentDraft?.id === draft.id;
                const displayTitle = draft.title.trim() || 'Untitled';
                const previewText = getDraftPreview(draft.body, undefined, displayTitle);
                const tagsToShow = draft.tags.slice(0, 2);
                const deepest = deepestByDraft?.get(draft.id);

                return (
                  <li key={draft.id}>
                    <button
                      type="button"
                      onClick={() => { selectDraft(draft); setActiveDraftId(draft.id); }}
                      className="draft-item"
                      aria-current={isActive ? 'true' : undefined}
                    >
                      <span className="draft-item-title" title={displayTitle}>{displayTitle}</span>
                      {previewText && <span className="draft-item-preview">{previewText}</span>}
                      {deepest && <span className="draft-item-deepest">Deepest word: <em>{deepest.word}</em></span>}
                      <span className="draft-item-meta">
                        {draft.id === newDraftId ? 'New draft' : listDate(draft.updatedAt)}
                        {tagsToShow.length > 0 && `, tagged ${tagsToShow.join(', ')}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {visibleDrafts.length > 0 && (
            <div className="drafts-side-foot">
              <button type="button" className="btn" onClick={handleExportAll}>
                {exported === 'all' ? 'Exported' : 'Export all'}
              </button>
              <button type="button" className="btn" onClick={() => handleRemove(visibleDrafts.map(draft => draft.id))} disabled={!!removal}>
                Delete all drafts
              </button>
              <p className="sheet-meta">{visibleDrafts.length} {visibleDrafts.length === 1 ? 'draft' : 'drafts'}</p>
            </div>
          )}
          {removal && (
            <div className="draft-removal">
              <p role="status">{deleting ? 'Deleting…' : removal.ids.size === 1 ? 'Draft removed.' : `${removal.ids.size} drafts removed.`}</p>
              {!deleting && <button type="button" className="btn btn-outline" onClick={() => {
                window.clearTimeout(removalTimer.current);
                revealRemovedDrafts(removal);
                setDraftNote(removal.ids.size === 1 ? 'Draft kept.' : 'Drafts kept.');
                window.requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true }));
              }} ref={focusUndo}>Undo delete</button>}
            </div>
          )}
          {draftNote && <p className="draft-library-note" role="status">{draftNote}</p>}
        </div>

        <div className="drafts-main">
          {persistError && (
            <div role="alert" className="drafts-alert">
              <p>{persistError}</p>
              <button type="button" className="sheet-close" onClick={() => setPersistError(null)} aria-label="Dismiss">
                <IconClose />
              </button>
            </div>
          )}
          {currentDraft ? (
            <>
              <div className="drafts-bar">
                {prefs.counters && metrics ? (
                  <p className="drafts-count">
                    <b>{metrics.words.toLocaleString()}</b> {metrics.words === 1 ? 'word' : 'words'}
                    <span className="drafts-count-more">, <b>{metrics.chars.toLocaleString()}</b> characters</span>
                    {prefs.readTime && metrics.words > 0 && (
                      <span className="drafts-count-more">, <b>{metrics.readTimeMinutes}</b> min to read</span>
                    )}
                  </p>
                ) : <span />}
                <div className="drafts-actions">
                  {prefs.search && (
                    <button
                      type="button"
                      className="act"
                      onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
                      aria-pressed={searchOpen}
                      title="Find in draft (Ctrl+F)"
                    >
                      <IconSearch />
                      <span>Find</span>
                    </button>
                  )}
                  <button type="button" className="act" data-draft-ack={copyStatus === 'pending' || copyStatus === 'copied' ? '' : undefined} onClick={handleCopyDraft} disabled={copyStatus === 'pending'} title="Copy the text of this draft">
                    {copyStatus === 'copied' ? <IconCheck /> : <IconCopy />}
                    <span>{copyStatus === 'pending' ? 'Copying…' : copyStatus === 'copied' ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button type="button" className="act" data-draft-ack={exported === 'draft' ? '' : undefined} onClick={handleExportDraft} title="Download as a Markdown file">
                    <IconDownload />
                    <span>{exported === 'draft' ? 'Exported' : 'Download'}</span>
                  </button>
                  <button type="button" className="act" onClick={() => setVersionHistoryOpen(true)} title="Earlier versions of this draft">
                    <IconHistory />
                    <span>History</span>
                  </button>
                  <button
                    type="button"
                    className="act"
                    onClick={() => setToolsPanelOpen(true)}
                    aria-label="Writing tools"
                    title="Writing tools (T)"
                  >
                    <IconSliders />
                    <span>Tools</span>
                  </button>
                </div>
              </div>

              {copyStatus === 'failed' && <p className="draft-library-note draft-action-note" role="alert">Could not copy. Select the text and copy it from the editor.</p>}
              <div className="drafts-body">
                {prefs.outline && (
                  <ResizableOutline
                    items={outline}
                    onItemClick={handleJumpTo}
                    onClose={() => handlePrefsChange({ outline: false })}
                  />
                )}

                <div className="draft-column">
                  <div className="draft-head">
                    <input
                      ref={newTitleRef}
                      type="text"
                      aria-label="Draft title"
                      value={currentDraft.title}
                      onChange={e => handleTitleChange(e.target.value)}
                      className="draft-title"
                      placeholder="Untitled"
                    />
                    {activeDeepest && <DeepestWordNote key={currentDraft.id} {...activeDeepest} />}
                    {prefs.tags && (
                      <div className="draft-tags">
                        {currentDraft.tags.map(tag => (
                          <span key={tag} className="draft-tag">
                            {tag}
                            <button type="button" onClick={() => handleRemoveTag(tag)} aria-label={`Remove tag ${tag}`}>
                              <IconClose />
                            </button>
                          </span>
                        ))}
                        <input
                          type="text"
                          aria-label="Add a tag"
                          value={newTagInput}
                          onChange={e => setNewTagInput(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && handleAddTag()}
                          placeholder="Add a tag"
                          enterKeyHint="done"
                          className="draft-tag-input"
                        />
                      </div>
                    )}
                  </div>

                  <Editor
                    key={currentDraft.id}
                    draft={currentDraft}
                    onChange={handleBodyChange}
                    grammarIssues={grammarIssues}
                    searchMatches={searchOpen ? searchMatches : NO_MATCHES}
                    currentMatchIndex={Math.min(currentSearchIndex, Math.max(0, searchMatches.length - 1))}
                    highlightedWords={highlightedWords}
                  />

                  <div className="draft-editor-foot">
                    <button type="button" className="btn" onClick={() => handleRemove([currentDraft.id])} disabled={!!removal}>Delete draft</button>
                  </div>

                  {showNotes && (
                    <div className="draft-notes">
                      <div className="draft-notes-inner">
                        {prefs.grammar && grammarIssues.length > 0 && (
                          <section aria-labelledby="draft-notes-writing">
                            <h3 id="draft-notes-writing">Writing notes</h3>
                            <ul>
                              {grammarIssues.slice(0, 5).map(issue => (
                                <li key={`${issue.startIndex}_${issue.message}`}>{issue.message}</li>
                              ))}
                            </ul>
                          </section>
                        )}
                        {prefs.keywordHighlighter && keywordFrequencies.length > 0 && (
                          <section aria-labelledby="draft-notes-repeated">
                            <h3 id="draft-notes-repeated">Repeated words</h3>
                            <ul className="repeated-words">
                              {keywordFrequencies.map(kf => (
                                <li key={kf.word}>
                                  {kf.word}
                                  <b>{kf.count}<span className="sr-only"> times</span></b>
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {prefs.scratchpad && (
                  <Scratchpad
                    value={currentDraft.scratchpad || ''}
                    onChange={handleScratchpadChange}
                    onClose={() => handlePrefsChange({ scratchpad: false })}
                  />
                )}
              </div>
            </>
          ) : loadState === 'ready' && (
            <div className="drafts-blank">
              <p>{visibleDrafts.length === 0 ? 'Drafts you write here or in Zen mode appear in this list.' : 'Choose a draft to open it.'}</p>
            </div>
          )}
        </div>
      </div>

      <ToolsPanel
        isOpen={toolsPanelOpen}
        onClose={closeTools}
        prefs={prefs}
        onPrefsChange={handlePrefsChange}
        onSaveVersion={currentDraft ? handleManualSnapshot : undefined}
        savingVersion={snapshotting}
        versionSaved={draftNote === 'Version saved.'}
      />

      {prefs.quickJump && (
        <CommandPalette
          isOpen={commandPaletteOpen}
          onClose={closeCommandPalette}
          outlineItems={outline}
          recentLines={recentLines}
          onJumpTo={handleJumpTo}
        />
      )}

      {prefs.search && (
        <SearchBox
          isOpen={searchOpen}
          onClose={closeSearch}
          query={searchQuery}
          caseSensitive={searchCaseSensitive}
          onSearch={handleSearch}
          onNext={handleNextMatch}
          onPrevious={handlePreviousMatch}
          currentMatch={Math.min(currentSearchIndex, Math.max(0, searchMatches.length - 1))}
          totalMatches={searchMatches.length}
        />
      )}

      {currentDraft && (
        <VersionHistory
          // A fresh instance per opening, so a half-finished restore does not
          // greet you the next time.
          key={versionHistoryOpen ? 'open' : 'closed'}
          isOpen={versionHistoryOpen}
          onClose={closeHistory}
          snapshots={currentDraft.snapshots}
          onRestore={handleRestoreSnapshot}
        />
      )}
    </div>
  );
};

const NO_MATCHES: SearchMatch[] = [];


export default DraftManager;
