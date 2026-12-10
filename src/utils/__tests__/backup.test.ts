import { describe, it, expect, beforeEach, vi } from 'vitest';
import { buildBackup, parseBackup, restoreBackup, clearAllLocalData } from '../backup';
import { DAILY_STORAGE_KEY, readDaily } from '../daily';
import { updateSettings, recordSession, getHistory, getSettings, getStats, getKeptPassages, resetAllData, toggleKeptPassage, __resetStoragePersistenceStateForTests, STORAGE_KEYS } from '../storage';
import * as draftStore from '../../lib/draftStore';
import { createDraft, updateDraftBody, getAllDrafts, clearDrafts, addSnapshot, restoreSnapshot, DRAFT_SNAPSHOT_LIMIT, getDraft } from '../../lib/draftStore';

beforeEach(async () => {
  __resetStoragePersistenceStateForTests();
  await clearDrafts();
});

describe('backup', () => {
  it('round-trips settings, sessions, and drafts', async () => {
    updateSettings({ theme: 'Glacier', soundEnabled: true, switchSound: 'typewriter' });
    recordSession({ mode: 'quote', startedAt: new Date(Date.now() - 30_000), endedAt: new Date(), wordsTyped: 10, charactersTyped: 50, wpm: 55, accuracy: 98 });
    const draft = await createDraft('Morning pages');
    await updateDraftBody(draft.id, 'Three pages of nothing much.');

    const backup = await buildBackup();
    const text = JSON.stringify(backup);

    // Wipe everything, then restore from the text.
    await clearAllLocalData();
    __resetStoragePersistenceStateForTests();
    expect(getHistory()).toHaveLength(0);
    expect(await getAllDrafts()).toHaveLength(0);
    expect(getSettings().theme).toBe('Void');

    const summary = await restoreBackup(parseBackup(text));
    expect(summary.sessions).toBe(1);
    expect(summary.drafts).toBe(1);
    expect(getSettings().theme).toBe('Glacier');
    expect(getSettings().switchSound).toBe('typewriter');
    expect(getHistory()).toHaveLength(1);
    expect(getStats().bestWpm).toBe(55);
    const restored = await getDraft(draft.id);
    expect(restored?.body).toBe('Three pages of nothing much.');
  });

  it('restores daily results and preserves prompt data already in the browser', async () => {
    const key = '2026-12-10';
    const passage = { id: 'lao-tzu-08', wpm: 72, accuracy: 98, seconds: 12, guess: 'right', rhythm: [56, 76], practice: 2 };
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ [key]: { passage, prompt: 'old prompt' } }));
    const backup = parseBackup(JSON.stringify(await buildBackup()));
    localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ [key]: { prompt: 'current prompt' } }));
    await restoreBackup(backup);
    expect(readDaily()[key]).toEqual({ passage: { ...passage, tries: 1 }, prompt: 'current prompt' });
  });

  it('cleans the kept list and merges restored IDs in keeping order', async () => {
    localStorage.setItem(STORAGE_KEYS.KEPT, JSON.stringify(['one', 'two', 'one', null, '  ']));
    expect(getKeptPassages()).toEqual(['one', 'two']);
    expect(toggleKeptPassage('one')).toBe(false);
    expect(toggleKeptPassage('three')).toBe(true);
    const backup = parseBackup(JSON.stringify(await buildBackup()));
    expect(backup.kept).toEqual(['two', 'three']);

    resetAllData();
    expect(localStorage.getItem(STORAGE_KEYS.KEPT)).toBeNull();
    expect(toggleKeptPassage('four')).toBe(true);
    expect(toggleKeptPassage('two')).toBe(true);
    await restoreBackup(backup);
    expect(getKeptPassages()).toEqual(['four', 'two', 'three']);
    await clearAllLocalData();
    expect(getKeptPassages()).toEqual([]);
  });

  it('merges rather than duplicates on a second restore', async () => {
    recordSession({ mode: 'zen', startedAt: new Date(Date.now() - 60_000), endedAt: new Date(), wordsTyped: 40, charactersTyped: 200 });
    const draft = await createDraft('Notes');
    const backup = await buildBackup();
    await restoreBackup(backup);
    await restoreBackup(backup);
    expect(getHistory()).toHaveLength(1);
    expect(await getAllDrafts()).toHaveLength(1);
    expect((await getDraft(draft.id))?.title).toBe('Notes');
  });

  it('keeps the newer draft when both sides changed', async () => {
    const draft = await createDraft('Essay');
    await updateDraftBody(draft.id, 'old');
    const backup = await buildBackup();
    await new Promise(r => setTimeout(r, 5));
    await updateDraftBody(draft.id, 'newer, kept');
    await restoreBackup(backup);
    expect((await getDraft(draft.id))?.body).toBe('newer, kept');
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('not json')).toThrow(/valid JSON/);
    expect(() => parseBackup(JSON.stringify({ app: 'other' }))).toThrow(/not a Zen Typer backup/);
    expect(() => parseBackup(JSON.stringify({ app: 'zen-typer', version: 99 }))).toThrow(/newer version/);
  });

  it('tolerates a sparse file', async () => {
    const parsed = parseBackup(JSON.stringify({ app: 'zen-typer', version: 1 }));
    expect(parsed.history).toEqual([]);
    expect(parsed.drafts).toEqual([]);
    expect(parsed.settings.theme).toBe('Void');
    await expect(restoreBackup(parsed)).resolves.toEqual({ sessions: 0, drafts: 0, settings: true });
  });

  it('clearAllLocalData removes every zt.* key and the drafts', async () => {
    updateSettings({ theme: 'Ember' });
    await createDraft('gone');
    window.localStorage.setItem('unrelated', '1');
    window.sessionStorage.setItem('zt.customText.pending', 'pending text');
    await clearAllLocalData();
    expect(window.localStorage.getItem(STORAGE_KEYS.SETTINGS)).toBeNull();
    expect(window.localStorage.getItem('unrelated')).toBe('1');
    expect(window.sessionStorage.getItem('zt.customText.pending')).toBeNull();
    expect(await getAllDrafts()).toHaveLength(0);
  });
});

it('keeps history and settings when the draft transaction fails', async () => {
  updateSettings({ theme: 'Glacier' });
  recordSession({ mode: 'zen', startedAt: new Date(Date.now() - 60000), endedAt: new Date(), wordsTyped: 5, charactersTyped: 20 });
  await createDraft('Blocked draft');
  const backup = await buildBackup();
  backup.settings = { ...backup.settings, theme: 'Washi' };
  backup.history = [];
  const write = vi.spyOn(draftStore, 'importDrafts').mockRejectedValueOnce(new DOMException('Blocked storage', 'SecurityError'));
  try {
    await expect(restoreBackup(backup)).rejects.toThrow();
    expect(getSettings().theme).toBe('Glacier');
    expect(getHistory()).toHaveLength(1);
  } finally {
    write.mockRestore();
  }
});

it('keeps only 500 sessions during restore and reports the number kept', async () => {
  const backup = await buildBackup();
  const session = recordSession({ mode: 'zen', startedAt: new Date(Date.now() - 60000), endedAt: new Date(), wordsTyped: 5, charactersTyped: 20 });
  backup.history = Array.from({ length: 501 }, (_, index) => ({
    ...session,
    id: `session-${index}`,
    date: new Date(1700000000000 + index * 1000).toISOString(),
  }));
  await expect(restoreBackup(backup)).resolves.toMatchObject({ sessions: 499 });
  expect(getHistory()).toHaveLength(500);
  expect(getHistory().some(item => item.id === 'session-0')).toBe(false);
});

it('restores a draft version atomically and keeps the current body within the 50 version cap', async () => {
  const draft = await createDraft('Versions');
  for (let i = 0; i < DRAFT_SNAPSHOT_LIMIT; i++) await addSnapshot(draft.id, `version ${i}`);
  const current = (await getDraft(draft.id))!;
  const version = current.snapshots[2]!;
  const restored = await restoreSnapshot(draft.id, version.id, 'unsaved text');
  expect(restored).toMatchObject({ body: version.body });
  expect(restored.snapshots).toHaveLength(DRAFT_SNAPSHOT_LIMIT);
  expect(restored.snapshots.slice(-2)).toMatchObject([
    { body: 'unsaved text', isRestore: false }, { body: version.body, isRestore: true },
  ]);
  expect(await getDraft(draft.id)).toEqual(restored);
});
