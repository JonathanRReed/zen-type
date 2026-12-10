import Dexie from 'dexie';

export interface Draft {
  id: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  snapshots: DraftSnapshot[];
  scratchpad?: string;
  origin?: 'zen';
}

export interface DraftSnapshot {
  id: string;
  body: string;
  ts: number;
  isRestore?: boolean;
}

export interface DraftPrefs {
  counters: boolean;
  readTime: boolean;
  outline: boolean;
  quickJump: boolean;
  search: boolean;
  tags: boolean;
  scratchpad: boolean;
  keywordHighlighter: boolean;
  grammar: boolean;
  preset: 'minimal' | 'structural' | 'editor-pro';
}

const DEFAULT_DRAFT_PREFS: DraftPrefs = {
  counters: true,
  readTime: true,
  outline: false,
  quickJump: true,
  search: true,
  tags: false,
  scratchpad: false,
  keywordHighlighter: false,
  grammar: false,
  preset: 'structural',
};

class DraftDatabase extends Dexie {
  drafts!: Dexie.Table<Draft, string>;

  constructor() {
    super('ZenTypeDrafts');
    this.version(1).stores({
      drafts: 'id, updatedAt, createdAt',
    });
  }
}

const db = new DraftDatabase();

export const DRAFT_STORAGE_TIMEOUT_MS = 5000;
export const DRAFT_SNAPSHOT_LIMIT = 50;

function normalizeTime(value: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(new Date(value).getTime()) ? value : fallback;
}

// Older or corrupt records may predate an array field. Normalize on read so
// callers can trust the shape instead of throwing on `undefined.slice`.
function normalizeDraft(draft: Draft): Draft {
  const createdAt = normalizeTime(draft.createdAt, normalizeTime(draft.updatedAt, 0));
  return {
    ...draft,
    title: typeof draft.title === 'string' ? draft.title : '',
    body: typeof draft.body === 'string' ? draft.body : '',
    createdAt,
    updatedAt: normalizeTime(draft.updatedAt, createdAt),
    tags: Array.isArray(draft.tags) ? [...new Set(draft.tags.filter(tag => typeof tag === 'string'))] : [],
    snapshots: Array.isArray(draft.snapshots)
      ? draft.snapshots.filter(snap => snap && typeof snap.id === 'string' && typeof snap.body === 'string' && Number.isFinite(snap.ts)).slice(-DRAFT_SNAPSHOT_LIMIT)
      : [],
    scratchpad: typeof draft.scratchpad === 'string' ? draft.scratchpad : '',
  };
}

// Start the deadline before opening IndexedDB. If a blocked connection opens
// after the deadline, abort before running the caller's transaction.
function inDrafts<T>(mode: 'r' | 'rw', work: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let transaction: typeof Dexie.currentTransaction | undefined;
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      if (transaction?.active) transaction.abort();
      reject(new Error('Draft storage did not respond. Try again.'));
    }, DRAFT_STORAGE_TIMEOUT_MS);
    const run = () => db.transaction(mode, db.drafts, async () => {
      transaction = Dexie.currentTransaction;
      if (expired) {
        transaction?.abort();
        throw new Error('Draft storage did not respond. Try again.');
      }
      return work();
    });
    const operation = db.hasFailed() ? db.open().then(run) : run();
    operation.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export function getAllDrafts(): Promise<Draft[]> {
  return inDrafts('r', async () => (await db.drafts.orderBy('updatedAt').reverse().toArray()).map(normalizeDraft));
}

export function getDraft(id: string): Promise<Draft | undefined> {
  return inDrafts('r', async () => {
    const draft = await db.drafts.get(id);
    return draft ? normalizeDraft(draft) : undefined;
  });
}

export function findRecentZenDraft(since: number): Promise<Draft | undefined> {
  return inDrafts('r', async () => {
    const draft = await db.drafts.where('updatedAt').aboveOrEqual(since).reverse()
      .filter(draft => !!draft.body.trim() && (draft.origin === 'zen' || !!draft.title?.startsWith('Zen session, ')))
      .first();
    return draft ? normalizeDraft(draft) : undefined;
  });
}

export async function createDraft(title: string = 'Untitled', origin?: Draft['origin']): Promise<Draft> {
  const now = Date.now();
  const draft: Draft = {
    id: `draft_${now}_${Math.random().toString(36).slice(2, 9)}`,
    title,
    body: '',
    tags: [],
    createdAt: now,
    updatedAt: now,
    snapshots: [],
    scratchpad: '',
    ...(origin ? { origin } : {}),
  };
  await inDrafts('rw', () => db.drafts.add(draft));
  return draft;
}

export async function updateDraft(id: string, updates: Partial<Draft>): Promise<void> {
  await inDrafts('rw', () => db.drafts.update(id, { ...updates, updatedAt: Date.now() }));
}

export async function updateDraftBody(id: string, body: string): Promise<void> {
  const updated = await inDrafts('rw', () => db.drafts.update(id, { body, updatedAt: Date.now() }));
  if (!updated) throw new Error('Draft no longer exists');
}

export function deleteDraft(id: string): Promise<void> {
  return deleteDrafts([id]);
}

export function deleteDrafts(ids: string[]): Promise<void> {
  return inDrafts('rw', () => db.drafts.bulkDelete(ids));
}

function makeSnapshot(body: string, isRestore: boolean): DraftSnapshot {
  return { id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, body, ts: Date.now(), isRestore };
}

export function addSnapshot(draftId: string, body: string, isRestore = false): Promise<Draft> {
  return inDrafts('rw', async () => {
    const stored = await db.drafts.get(draftId);
    if (!stored) throw new Error('This draft no longer exists.');
    const draft = normalizeDraft(stored);
    draft.snapshots = [...draft.snapshots, makeSnapshot(body, isRestore)].slice(-DRAFT_SNAPSHOT_LIMIT);
    draft.updatedAt = Date.now();
    await db.drafts.put(draft);
    return draft;
  });
}

export function restoreSnapshot(draftId: string, snapshotId: string, currentBody?: string): Promise<Draft> {
  return inDrafts('rw', async () => {
    const stored = await db.drafts.get(draftId);
    if (!stored) throw new Error('This draft no longer exists.');
    const draft = normalizeDraft(stored);
    const snapshot = draft.snapshots.find(s => s.id === snapshotId);
    if (!snapshot) throw new Error('This version no longer exists.');
    draft.snapshots = [
      ...draft.snapshots,
      makeSnapshot(currentBody ?? draft.body, false),
      makeSnapshot(snapshot.body, true),
    ].slice(-DRAFT_SNAPSHOT_LIMIT);
    draft.body = snapshot.body;
    draft.updatedAt = Date.now();
    await db.drafts.put(draft);
    return draft;
  });
}

/** Every draft, for backups. */
export function exportDrafts(): Promise<Draft[]> {
  return inDrafts('r', async () => (await db.drafts.toArray()).map(normalizeDraft));
}

/** Merge drafts by ID, keeping the most recently edited copy. */
export function importDrafts(drafts: Draft[]): Promise<number> {
  return inDrafts('rw', async () => {
    let written = 0;
    for (const incoming of drafts) {
      const draft = normalizeDraft(incoming);
      const current = await db.drafts.get(draft.id);
      if (!current || (draft.updatedAt ?? 0) >= (current.updatedAt ?? 0)) {
        await db.drafts.put(draft);
        written += 1;
      }
    }
    return written;
  });
}

export function clearDrafts(): Promise<void> {
  return inDrafts('rw', () => db.drafts.clear());
}

// Preferences stored in localStorage for simplicity
const PREFS_KEY = 'zt.draft.prefs.v1';
const LEGACY_PREFS_KEY = 'zt.draft.prefs';

export function getDraftPrefs(): DraftPrefs {
  if (typeof window === 'undefined') return DEFAULT_DRAFT_PREFS;
  
  try {
    const stored = localStorage.getItem(PREFS_KEY) || localStorage.getItem(LEGACY_PREFS_KEY);
    if (!stored) return DEFAULT_DRAFT_PREFS;
    return { ...DEFAULT_DRAFT_PREFS, ...JSON.parse(stored) };
  } catch {
    return DEFAULT_DRAFT_PREFS;
  }
}

export function saveDraftPrefs(prefs: Partial<DraftPrefs>): boolean {
  if (typeof window === 'undefined') return false;
  
  try {
    const current = getDraftPrefs();
    const updated = { ...current, ...prefs };
    localStorage.setItem(PREFS_KEY, JSON.stringify(updated));
    return true;
  } catch (e) {
    console.error('Failed to save draft preferences:', e);
    return false;
  }
}

// Active draft tracking for zen mode
const ACTIVE_DRAFT_KEY = 'zt.activeDraft';

export function getActiveDraftId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(ACTIVE_DRAFT_KEY);
  } catch {
    return null;
  }
}

export function setActiveDraftId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) {
      localStorage.setItem(ACTIVE_DRAFT_KEY, id);
      window.dispatchEvent(new CustomEvent('activeDraftChanged', { detail: { id } }));
    } else {
      localStorage.removeItem(ACTIVE_DRAFT_KEY);
      window.dispatchEvent(new CustomEvent('activeDraftChanged', { detail: { id: null } }));
    }
  } catch (e) {
    console.error('Failed to persist active draft id:', e);
  }
}

