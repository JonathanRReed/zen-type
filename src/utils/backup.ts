// Back up and restore everything the app keeps in this browser: settings,
// lifetime stats, session history, hint flags, and every draft with its
// snapshots. One JSON file, nothing uploaded anywhere. This is the local-only
// answer to sync: take the file with you.

import {
  STORAGE_KEYS,
  getSettings,
  getStats,
  getHistory,
  getHints,
  updateSettings,
  getKeptPassages,
  parseKeptPassages,
  saveSettings,
  setJSON,
  normalizeSettings,
  HISTORY_LIMIT,
  type Settings,
  type Stats,
  type SessionRecord,
  type Hints,
} from './storage';
import {
  exportDrafts,
  importDrafts,
  clearDrafts,
  getDraftPrefs,
  saveDraftPrefs,
  type Draft,
  type DraftPrefs,
} from '../lib/draftStore';

import { DAILY_STORAGE_KEY, parseDailyLog, readDaily, type DailyLog } from './daily';

const BACKUP_VERSION = 1;
export const LOCAL_UNDO_MS = 8000;
const FILE_READ_TIMEOUT_MS = 5000;

export interface Backup {
  app: 'zen-typer';
  version: number;
  exportedAt: string;
  settings: Settings;
  stats: Stats;
  history: SessionRecord[];
  hints: Hints;
  drafts: Draft[];
  draftPrefs: DraftPrefs;
  daily?: DailyLog;
  kept?: string[];
}

export interface RestoreSummary {
  sessions: number;
  drafts: number;
  settings: boolean;
}

export async function buildBackup(): Promise<Backup> {
  return {
    app: 'zen-typer',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: getSettings(),
    stats: getStats(),
    history: getHistory(),
    hints: getHints(),
    drafts: await exportDrafts(),
    draftPrefs: getDraftPrefs(),
    daily: readDaily(),
    kept: getKeptPassages(),
  };
}

export async function downloadBackup(): Promise<void> {
  const backup = await buildBackup();
  const stamp = new Date().toISOString().slice(0, 10);
  downloadLocalFile(JSON.stringify(backup, null, 2), `zen-typer-backup-${stamp}.json`, 'application/json');
}

export function downloadLocalFile(text: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Throws with a plain-language message when the file is not a Zen Typer backup. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!isRecord(data) || data.app !== 'zen-typer') {
    throw new Error('That file is not a Zen Typer backup.');
  }
  if (typeof data.version !== 'number' || data.version > BACKUP_VERSION) {
    throw new Error('That backup was made by a newer version of Zen Typer.');
  }
  const history = Array.isArray(data.history)
    ? (data.history as unknown[]).filter((r): r is SessionRecord => isRecord(r) && typeof r.date === 'string' && typeof r.id === 'string')
    : [];
  const drafts = Array.isArray(data.drafts)
    ? (data.drafts as unknown[]).filter((d): d is Draft => isRecord(d) && typeof d.id === 'string' && typeof d.body === 'string')
    : [];
  return {
    app: 'zen-typer',
    version: data.version,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
    settings: normalizeSettings(data.settings),
    stats: isRecord(data.stats) ? (data.stats as unknown as Stats) : getStats(),
    history,
    hints: isRecord(data.hints) ? (data.hints as Hints) : {},
    drafts,
    ...(isRecord(data.daily) ? { daily: parseDailyLog(data.daily) } : {}),
    ...(Array.isArray(data.kept) ? { kept: parseKeptPassages(data.kept) } : {}),
    draftPrefs: isRecord(data.draftPrefs) ? ({ ...getDraftPrefs(), ...(data.draftPrefs as Partial<DraftPrefs>) }) : getDraftPrefs(),
  };
}

/**
 * Merge a backup into this browser. Sessions and drafts are unioned by id
 * (newer draft wins); settings, stats, and hints are taken from the file.
 */
export async function restoreBackup(backup: Backup): Promise<RestoreSummary> {
  // Finish the draft transaction before touching settings or stats.
  const drafts = await importDrafts(backup.drafts).catch(() => {
    throw new Error('Could not restore drafts. Check browser storage and try again.');
  });
  const existing = getHistory();
  const byId = new Map(existing.map(r => [r.id, r]));
  const incoming = new Set(backup.history.map(session => session.id));
  for (const r of backup.history) byId.set(r.id, r);
  const merged = Array.from(byId.values()).sort((a, b) => a.date.localeCompare(b.date));
  const trimmed = merged.length > HISTORY_LIMIT ? merged.slice(merged.length - HISTORY_LIMIT) : merged;
  try {
    const values: Record<string, unknown> = {
      [STORAGE_KEYS.HISTORY]: trimmed,
      [STORAGE_KEYS.STATS]: backup.stats,
      [STORAGE_KEYS.HINTS]: { ...getHints(), ...backup.hints },
      [STORAGE_KEYS.SETTINGS]: backup.settings,
    };
    if (backup.kept?.length) {
      values[STORAGE_KEYS.KEPT] = [...new Set([...getKeptPassages(), ...backup.kept])];
    }
    for (const [key, value] of Object.entries(values)) {
      setJSON(key, value);
      if (localStorage.getItem(key) !== JSON.stringify(value)) throw new Error('Storage write failed.');
    }
    if (backup.daily) {
      // Keep this browser's own record for a date; the backup fills the gaps.
      const daily = readDaily();
      for (const [key, entry] of Object.entries(backup.daily)) {
        daily[key] = { ...entry, ...daily[key] };
      }
      setJSON(DAILY_STORAGE_KEY, daily);
    }
    if (!saveDraftPrefs(backup.draftPrefs)) throw new Error('Draft preferences could not be saved.');
    saveSettings(backup.settings);
    updateSettings(backup.settings);
  } catch {
    throw new Error(drafts
      ? 'Drafts were restored, but some other data could not be saved. Keep your backup.'
      : 'Some data could not be restored to browser storage. Keep your backup.');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sessionRecorded', { detail: null }));
  }
  return { sessions: trimmed.filter(session => incoming.has(session.id)).length, drafts, settings: true };
}

export async function restoreFromFile(file: File): Promise<RestoreSummary> {
  const text = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const timer = window.setTimeout(() => {
      reject(new Error('The backup took too long to read. Choose the file again.'));
      reader.abort();
    }, FILE_READ_TIMEOUT_MS);
    reader.onloadend = () => window.clearTimeout(timer);
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the backup file.'));
    reader.onabort = () => reject(new Error('Reading the backup was cancelled.'));
    try {
      reader.readAsText(file);
    } catch {
      window.clearTimeout(timer);
      reject(new Error('Could not read the backup file.'));
    }
  });
  return restoreBackup(parseBackup(text));
}

/** Remove everything: settings, stats, history, hints, and all drafts. */
export async function clearAllLocalData(): Promise<void> {
  await clearDrafts();
  if (typeof window === 'undefined') return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const key of keys) {
      if (key?.startsWith('zt.')) storage.removeItem(key);
    }
  }
}
