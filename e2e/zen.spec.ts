import { test, expect, type Page } from '@playwright/test';
import { localJSON, markSeen, open, tabTo } from './helpers';

test.beforeEach(async ({ page }) => {
  await markSeen(page);
});

test('words commit on space, the stats bar counts them, and hiding the tab records the session', async ({ page }) => {
  await open(page, '/zen/');
  const input = page.getByLabel('Free-flow typing input');
  await expect(input).toBeFocused();
  await page.keyboard.type('still water runs ', { delay: 20 });
  await expect(input).toHaveValue('');

  const bar = page.getByRole('region', { name: 'Zen session statistics' });
  // The canvas publishes stats about once a second from its frame loop, which
  // slows down a lot under software WebGL on a busy machine.
  await expect(bar).toContainText('3', { timeout: 10_000 });

  // Leave the tab: the session should land in history without a menu trip.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const history = await localJSON<Array<{ mode: string; words: number }>>(page, 'zt.history');
  expect(history).toHaveLength(1);
  expect(history![0]).toMatchObject({ mode: 'zen', words: 3 });
});

test('the typed words are saved as a draft', async ({ page }) => {
  await open(page, '/zen/');
  await page.keyboard.type('a quiet line ', { delay: 20 });
  await expect.poll(() => page.evaluate(() => localStorage.getItem('zt.activeDraft'))).toBeTruthy();
  await expect.poll(() => page.evaluate(async () => {
    const req = indexedDB.open('ZenTypeDrafts');
    const db = await new Promise<IDBDatabase>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    try {
      if (!db.objectStoreNames.contains('drafts')) return false;
      const tx = db.transaction('drafts', 'readonly');
      const all = await new Promise<Array<{ body: string }>>((resolve, reject) => {
        const r = tx.objectStore('drafts').getAll();
        r.onsuccess = () => resolve(r.result as Array<{ body: string }>);
        r.onerror = () => reject(r.error);
      });
      return all.some(draft => draft.body.startsWith('a quiet line'));
    } finally {
      db.close();
    }
  })).toBe(true);
});

test('reset session from the pause menu records and reloads', async ({ page }) => {
  await open(page, '/zen/');
  await page.keyboard.type('one two ', { delay: 20 });
  await page.keyboard.press('Escape');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Reset Session' }).click();
  await page.waitForLoadState('load');
  await expect.poll(async () => (await localJSON<unknown[]>(page, 'zt.history'))?.length ?? 0).toBe(1);
});

test('timed flow shows a countdown and can be turned off from settings', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('zt.settings', JSON.stringify({ timedFlowMinutes: 3 }));
  });
  await open(page, '/zen/');
  await expect(page.locator('[data-flow-countdown]')).toBeVisible();
  await expect(page.locator('[data-flow-countdown]')).toContainText(/[0-9]:[0-5][0-9]/);
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('zt.settings') || '{}');
    localStorage.setItem('zt.settings', JSON.stringify({ ...raw, timedFlowMinutes: 0 }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'zt.settings' }));
  });
  await expect(page.locator('[data-flow-countdown]')).toHaveCount(0);
});

test('after picking a theme with the mouse, the first word is written whole', async ({ page }) => {
  await open(page, '/zen/');
  await page.getByRole('button', { name: /theme, toggle theme/ }).click();
  await page.getByRole('menu', { name: 'Color themes' }).getByRole('button', { name: 'Forest' }).click();
  await expect(page.locator('html')).toHaveClass(/theme-forest/);
  const input = page.getByLabel('Free-flow typing input');
  await expect(input).not.toBeFocused();

  await page.keyboard.type('still', { delay: 20 });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('still');
  await page.keyboard.type(' water ', { delay: 20 });
  await expect(input).toHaveValue('');
  await page.waitForTimeout(1500);
  const bodies = await page.evaluate(async () => {
    const req = indexedDB.open('ZenTypeDrafts');
    const db = await new Promise<IDBDatabase>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    const tx = db.transaction('drafts', 'readonly');
    const all = await new Promise<Array<{ body: string }>>((resolve, reject) => {
      const r = tx.objectStore('drafts').getAll();
      r.onsuccess = () => resolve(r.result as Array<{ body: string }>);
      r.onerror = () => reject(r.error);
    });
    return all.map(d => d.body);
  });
  expect(bodies.some(b => b.startsWith('still water'))).toBe(true);
});

test('Space and Enter press a header button reached with Tab, and write nothing', async ({ page }) => {
  await open(page, '/zen/');
  const input = page.getByLabel('Free-flow typing input');
  await tabTo(page, /sound effects/);
  const sound = page.locator('header button[aria-pressed]');
  const pressed = await sound.getAttribute('aria-pressed');
  await page.keyboard.press(' ');
  await expect(sound).not.toHaveAttribute('aria-pressed', pressed!);
  await expect(sound).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sound).toHaveAttribute('aria-pressed', pressed!);
  await expect(sound).toBeFocused();
  await expect(input).toHaveValue('');
});

test('Backspace on a header control takes back a whole emoji, and a key replaces the selection', async ({ page }) => {
  await open(page, '/zen/');
  const input = page.getByLabel('Free-flow typing input');
  await page.keyboard.type('hi', { delay: 20 });
  await page.keyboard.insertText('🙂');
  await expect(input).toHaveValue('hi🙂');
  await page.getByRole('button', { name: /theme, toggle theme/ }).focus();
  await page.keyboard.press('Backspace');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('hi');
  await input.evaluate((el: HTMLInputElement) => el.setSelectionRange(0, 2));
  await page.getByRole('button', { name: /theme, toggle theme/ }).focus();
  await page.keyboard.press('o');
  await expect(input).toHaveValue('o');
});

async function draftBodies(page: Page): Promise<Array<{ title: string; body: string }>> {
  return page.evaluate(async () => {
    const req = indexedDB.open('ZenTypeDrafts');
    const db = await new Promise<IDBDatabase>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    const tx = db.transaction('drafts', 'readonly');
    return new Promise<Array<{ title: string; body: string }>>((resolve, reject) => {
      const r = tx.objectStore('drafts').getAll();
      r.onsuccess = () => resolve(r.result as Array<{ title: string; body: string }>);
      r.onerror = () => reject(r.error);
    });
  });
}

type DailyStore = Record<string, { prompt?: { index: number; words: number; draftId?: string; doneAt?: number; dismissed?: boolean } }>;

test("writing to today's prompt fills the line to 100 words, and a reload keeps it done", async ({ page }) => {
  await open(page, '/zen/');
  const offer = page.getByRole('group', { name: "Today's prompt" });
  await expect(offer).toBeVisible();
  const promptText = (await offer.locator('.daily-offer-text').textContent())!.replace(/^Today\s*/, '').trim();
  await offer.getByRole('button', { name: 'Write to this' }).click();

  const input = page.getByLabel('Free-flow typing input');
  await expect(input).toBeFocused();
  await expect(offer).toHaveCount(0);
  await expect(page.locator('.daily-prompt-text')).toHaveText(promptText);
  const goal = page.locator('.daily-goal');
  await expect(goal).toContainText('0 of 100 words');

  // One input event per word, the way a fast typist's spaces land.
  for (let i = 0; i < 60; i++) await page.keyboard.insertText(`word${i} `);
  await expect(goal).toContainText('60 of 100 words');
  await expect(goal).not.toHaveAttribute('data-done', 'true');
  for (let i = 60; i < 102; i++) await page.keyboard.insertText(`word${i} `);
  await expect(goal).toContainText('102 words');
  await expect(goal).toHaveAttribute('data-done', 'true');
  await expect(page.getByRole('status').filter({ hasText: "100 words on today's prompt." })).toBeVisible();
  const note = page.getByText("Tomorrow's prompt arrives at midnight.");
  await expect(note).toBeVisible();

  const daily = await localJSON<DailyStore>(page, 'zt.daily');
  const day = Object.values(daily ?? {})[0]?.prompt;
  expect(day).toMatchObject({ words: 102 });
  expect(day?.doneAt).toBeGreaterThan(0);
  // The draft is titled with the date and the prompt, and holds the words.
  await expect.poll(async () => (await draftBodies(page)).find(d => d.title.endsWith(promptText))?.body.trim().split(/\s+/).length ?? 0).toBe(102);

  await page.reload();
  await expect(page.locator('html[data-app-ready="1"]')).toHaveCount(1, { timeout: 15_000 });
  await expect(goal).toHaveAttribute('data-done', 'true');
  await expect(goal).toContainText('102 words');
  await expect(note).toBeVisible();
  await expect(page.locator('.daily-prompt-text')).toHaveText(promptText);
  await expect(offer).toHaveCount(0);
  // The arc is full and stays full.
  const scale = await goal.locator('i').evaluate(el => (el as HTMLElement).style.transform);
  expect(scale).toBe('scaleX(1)');
});

test("the prompt stays out of the way: typing hides it, and Not today is remembered", async ({ page }) => {
  await open(page, '/zen/');
  const offer = page.getByRole('group', { name: "Today's prompt" });
  await expect(offer).toBeVisible();
  await page.keyboard.type('just writing ', { delay: 20 });
  await expect(offer).toHaveCount(0);
  await expect(page.locator('.daily-goal')).toHaveCount(0);
  await expect.poll(async () => (await draftBodies(page)).some(d => d.title.startsWith('Zen session') && d.body.startsWith('just writing'))).toBe(true);

  await page.reload();
  await expect(page.locator('html[data-app-ready="1"]')).toHaveCount(1, { timeout: 15_000 });
  await offer.getByRole('button', { name: 'Not today' }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.getByLabel('Free-flow typing input')).toBeFocused();
  const reopen = page.getByRole('button', { name: "Today's prompt" });
  await expect(reopen).toBeVisible();

  await page.reload();
  await expect(page.locator('html[data-app-ready="1"]')).toHaveCount(1, { timeout: 15_000 });
  await expect(reopen).toBeVisible();
  await expect(offer).toHaveCount(0);
  await reopen.click();
  await expect(offer).toBeVisible();
});
