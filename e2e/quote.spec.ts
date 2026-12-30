import { test, expect } from '@playwright/test';
import { readQuote, typeQuote, finishOneQuote, expectProgress, localJSON, markSeen, open } from './helpers';

test.beforeEach(async ({ page }) => {
  await markSeen(page);
});

test('typing a quote to the end records a session and shows the result', async ({ page }) => {
  await open(page, '/quote/');
  const text = await readQuote(page);
  expect(text.length).toBeGreaterThan(10);

  await typeQuote(page, text);

  const card = page.locator('.result');
  await expect(card).toBeVisible();
  await expect(card.getByText('Accuracy')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Type again' })).toBeVisible();

  // The stats line counts the finished quote once, not twice.
  const words = page.locator('.stats-bar .tally > div', { hasText: 'Words' }).locator('dd');
  await expect(words).toHaveText(String(Math.floor(text.length / 5)));

  const history = await localJSON<Array<{ mode: string; wpm?: number; accuracy?: number; quoteId?: string }>>(page, 'zt.history');
  expect(history).toHaveLength(1);
  expect(history![0]!.mode).toBe('quote');
  expect(history![0]!.accuracy).toBe(100);
  expect(history![0]!.quoteId).toBeTruthy();

  const stats = await localJSON<{ sessionsCompleted: number; bestWpm: number }>(page, 'zt.stats');
  expect(stats?.sessionsCompleted).toBe(1);
  expect(stats?.bestWpm).toBeGreaterThan(0);
});

test('a wrong key is marked, backspace rewinds to it, and the sitting tallies the mistake', async ({ page }) => {
  await open(page, '/quote/');
  const text = await readQuote(page);
  // Miss on a letter, not a space: a letter typed where a space belongs is
  // counted as an "extra", which is a different bucket.
  const at = text.search(/[a-z]/i) === 0 ? text.slice(1).search(/[a-z]/i) + 1 : text.search(/[a-z]/i);
  await typeQuote(page, text.slice(0, at));
  await page.keyboard.type(text[at] === 'z' ? 'q' : 'z');
  await expect(page.locator('.passage-text .q-miss')).toHaveCount(1);
  await expect(page.locator('.q-rewind')).toHaveText(text[at]!);
  await expectProgress(page, at + 1, 1);
  await page.keyboard.type(text.slice(at + 1, at + 3));
  await page.keyboard.press('Backspace');
  await expect(page.locator('.passage-text .q-miss')).toHaveCount(0);
  await expect(page.locator('.q-rewind')).toHaveCount(0);
  await expectProgress(page, at, 0);
  await typeQuote(page, text.slice(at));
  await expect(page.locator('.result')).toBeVisible();
  await expect(page.locator('.result')).toContainText('1 wrong key.');
});

test('Type again repeats the passage and Race last run brings back the ghost', async ({ page }) => {
  await open(page, '/quote/');
  const text = await finishOneQuote(page);
  await page.getByRole('button', { name: 'Type again' }).click();
  expect(await readQuote(page)).toBe(text);
  await typeQuote(page, text.slice(0, 1));
  // Leave enough time for a ghost to step ahead if this were a race.
  await expect(page.locator('.q-pace')).not.toBeAttached();
  await page.waitForTimeout(450);
  await expect(page.locator('.q-pace')).not.toBeAttached();
  await typeQuote(page, text.slice(1));
  await expect(page.locator('.result-note')).toContainText('your last time on this passage');

  await page.getByRole('button', { name: 'Race last run' }).click();
  expect(await readQuote(page)).toBe(text);
  await typeQuote(page, text.slice(0, 4), 0);
  await expect(page.locator('.q-ghost')).toHaveCount(1);
  await typeQuote(page, text.slice(4));
  await expect(page.locator('.result-note')).toContainText('your last run');
});

test('a phrase drill returns to the same result without changing history or stats', async ({ page }) => {
  await open(page, '/quote/');
  const text = await readQuote(page);
  await typeQuote(page, text[0] === 'z' ? 'q' : 'z');
  await typeQuote(page, text.slice(1));
  const result = page.getByRole('region', { name: 'Result' });
  const point = result.getByRole('button', { name: /Try the phrase around.*missed here/ });
  await expect(point).toBeVisible();
  const history = await localJSON(page, 'zt.history');
  const stats = await localJSON(page, 'zt.stats');
  expect(history).toHaveLength(1);

  await page.keyboard.press('Tab');
  await expect(point).toBeFocused();
  await page.keyboard.press('Enter');
  const phrase = await readQuote(page);
  expect(text).toContain(phrase);
  const wordCount = text.trim().split(/\s+/).length;
  expect(phrase.split(/\s+/)).toHaveLength(Math.min(wordCount, wordCount <= 5 ? 3 : 5));
  await expect(result).toBeHidden();
  await expect(page.getByLabel('Type the phrase shown here')).toBeFocused();
  await expect(page.locator('.quote-stage > [role="status"]')).toContainText(phrase);
  await typeQuote(page, phrase);
  await expect(page.locator('.quote-stage > [role="status"]')).toHaveText('Clean.');
  await page.keyboard.press('Escape');
  await expect(result).toBeVisible();
  await expect(point).toBeFocused();
  expect(await readQuote(page)).toBe(text);
  expect(await localJSON(page, 'zt.history')).toEqual(history);
  expect(await localJSON(page, 'zt.stats')).toEqual(stats);

  await page.keyboard.press('Space');
  await typeQuote(page, (phrase[0] === 'z' ? 'q' : 'z') + phrase.slice(1));
  await expect(page.locator('.quote-stage > [role="status"]')).toHaveText('1 slip.');
  await page.getByRole('button', { name: 'Back to result' }).click();
  await expect(result).toBeVisible();
  expect(await localJSON(page, 'zt.history')).toEqual(history);
});

test('with stats hidden, the passage credit and actions come before optional details', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('zt.settings', JSON.stringify({ showStats: false })));
  await open(page, '/quote/');
  await finishOneQuote(page);
  const result = page.getByRole('region', { name: 'Result' });
  await expect(page.locator('astro-island .passage-credit')).toBeVisible();
  await expect(result.getByRole('button', { name: 'Next quote' })).toBeVisible();
  await expect(result.getByText('Accuracy')).toBeHidden();
  await result.getByText('Details', { exact: true }).click();
  await expect(result.getByText('Accuracy')).toBeVisible();
});

test('Keep saves the passage across reload and can remove it in place', async ({ page }) => {
  await open(page, '/quote/');
  const text = await finishOneQuote(page);
  const id = (await localJSON<Array<{ quoteId: string }>>(page, 'zt.history'))![0]!.quoteId;
  const result = page.getByRole('region', { name: 'Result' });
  await result.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(result.getByRole('button', { name: 'Kept', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await localJSON(page, 'zt.kept')).toEqual([id]);

  await open(page, '/quote/');
  expect(await finishOneQuote(page)).toBe(text);
  await result.getByRole('button', { name: 'Kept', exact: true }).click();
  await expect(result.getByRole('button', { name: 'Removed', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(await localJSON(page, 'zt.kept')).toEqual([]);
  expect(await readQuote(page)).toBe(text);
});

test('new quote loads a different quote and the target pace marker shows when set', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('zt.settings', JSON.stringify({ targetWpm: 40 }));
  });
  await open(page, '/quote/');
  const first = await readQuote(page);
  await page.getByRole('button', { name: 'New quote' }).click();
  await expect.poll(() => readQuote(page)).not.toBe(first);
  const text = await readQuote(page);
  // Assert the application's focus contract; do not focus it here and mask a race.
  await expect(page.getByRole('textbox', { name: 'Type the quote shown here' })).toBeFocused();
  await typeQuote(page, text.slice(0, 2));
  await expectProgress(page, 2);
  // Separate lost input / clock-start failures from a missing pace marker.
  const stats = page.getByRole('region', { name: 'Quote session statistics' });
  await expect(stats.getByText(/^\d+:\d{2}$/)).not.toHaveText('0:00', { timeout: 4000 });
  await expect(page.locator('.passage-text .q-pace')).toHaveCount(1, { timeout: 4000 });
});

test('custom text replaces the quote', async ({ page }) => {
  await open(page, '/quote/');
  await page.getByRole('button', { name: 'Custom text' }).click();
  const dialog = page.getByRole('dialog', { name: 'Type your own text' });
  await expect(dialog).toBeVisible();
  // Pasted text arrives with line breaks and typographic characters; what
  // lands on the page has to be typeable on a plain keyboard.
  await dialog.getByLabel('Text to practice').fill('Plain \u201Cwords\u201D\nto practice \u2014 on.');
  await dialog.getByRole('button', { name: 'Start typing' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => readQuote(page)).toBe('Plain "words" to practice - on.');
  await expect(page.getByLabel('Type the quote shown here')).toBeFocused();
  await finishOneQuote(page);
  await expect(page.locator('astro-island .passage-credit')).toContainText('Your own text');
});

test('Enter brings the next quote once one is finished, and does nothing before', async ({ page }) => {
  await open(page, '/quote/');
  const first = await readQuote(page);
  await page.keyboard.press('Enter');
  expect(await readQuote(page)).toBe(first);
  await finishOneQuote(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('.result')).toHaveCount(0);
  await expect.poll(() => readQuote(page)).not.toBe(first);
  await expectProgress(page, 0, 0);
});

test('the server-rendered passage has the same text structure as the hydrated one', async ({ page }) => {
  await open(page, '/');
  const parts = (selector: string) => page.locator(selector).evaluate(el => ({
    now: el.querySelector('.q-now')?.textContent,
    text: el.textContent,
  }));
  expect(await parts('.quote-boot .passage-text')).toEqual(await parts('astro-island .passage-text'));
});

test('a wrong key does not reflow the passage, and the caret follows the cursor', async ({ page }) => {
  // Reduced motion makes the caret move without a transition, so its position
  // can be read straight away. Software WebGL draws too few frames a second
  // for a timed glide to be worth waiting on.
  await page.addInitScript(() => {
    localStorage.setItem('zt.settings', JSON.stringify({ reducedMotion: true }));
  });
  await open(page, '/quote/');
  const text = await readQuote(page);
  const passage = page.locator('astro-island .passage-text');
  const before = await passage.boundingBox();
  await typeQuote(page, text.slice(0, 3));
  await page.keyboard.type(text[3] === '~' ? '^' : '~');
  await expectProgress(page, 4, 1);
  const after = await passage.boundingBox();
  expect(after!.width).toBeCloseTo(before!.width, 0);
  expect(after!.height).toBeCloseTo(before!.height, 0);

  // The caret sits on the character about to be typed.
  const gap = await page.evaluate(() => {
    const caret = document.querySelector('.passage-caret')!.getBoundingClientRect();
    const now = document.querySelector('.passage-text .q-now')!.getBoundingClientRect();
    return Math.abs(caret.left - now.left);
  });
  expect(gap).toBeLessThan(6);
});

// The first key after a header control used to only bring focus back, so the
// whole passage was judged one key off.
test('after picking a theme with the mouse, the first key is typed and the quote finishes clean', async ({ page }) => {
  await open(page, '/quote/');
  const text = await readQuote(page);
  await page.getByRole('button', { name: /theme, toggle theme/ }).click();
  await page.getByRole('menu', { name: 'Color themes' }).getByRole('button', { name: 'Ember' }).click();
  await expect(page.locator('html')).toHaveClass(/theme-ember/);
  await expect(page.getByRole('button', { name: /theme, toggle theme/ })).toBeFocused();

  await typeQuote(page, text.slice(0, 5));
  await expectProgress(page, 5, 0);
  await typeQuote(page, text.slice(5));
  await expect(page.locator('.result')).toBeVisible();
  await expect(page.locator('.result-note')).toContainText('No mistakes.');
});

test('after picking a theme from the keyboard, the first key is typed too', async ({ page }) => {
  await open(page, '/quote/');
  const text = await readQuote(page);
  const toggle = page.getByRole('button', { name: /theme, toggle theme/ });
  const themeClass = () => page.evaluate(() => [...document.documentElement.classList].find(c => c.startsWith('theme-')));
  const before = await themeClass();
  expect(before).toBeTruthy();
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu', { name: 'Color themes' })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu', { name: 'Color themes' })).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect.poll(themeClass).not.toBe(before);

  await typeQuote(page, text);
  await expect(page.locator('.result')).toBeVisible();
  await expect(page.locator('.result-note')).toContainText('No mistakes.');
});

test('a theme picked in another tab reaches this one whole, scene and page together', async ({ page, context }) => {
  await markSeen(page);
  await open(page, '/');
  const before = await page.evaluate(() => document.documentElement.className);
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('zt.settings') || '{}');
    localStorage.setItem('zt.settings', JSON.stringify({ ...raw, theme: 'Ember' }));
  });
  await expect(page.locator('html.theme-ember')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.className)).not.toBe(before);
  await other.close();
});
