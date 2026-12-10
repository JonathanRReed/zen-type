import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expectProgress, finishOneQuote, localJSON, markSeen, open, readQuote, typeQuote } from './helpers';
import type { DailyLog } from '../src/utils/daily';
import type { SessionRecord } from '../src/utils/storage';
import { writerClues } from '../src/data/writers';

test.use({ timezoneId: 'America/Chicago' });

const key = '2026-12-10';
const author = 'Lao Tzu';
const resultName = 'Passage complete';
const gridRow = /^[▁▄█·]( [▁▄█·]){4}$/u;
const thursdayPassage = 'Let it be still, and it will gradually become clear.';

async function revealWriter(page: Page) {
  const guess = page.getByRole('region', { name: 'Guess the writer' });
  const result = page.getByRole('region', { name: resultName });
  await expect(guess.or(result)).toBeVisible();
  for (let i = 0; i < 3 && await guess.isVisible(); i++) {
    await guess.locator('button:not(:disabled)').first().click();
    await expect(guess.locator('button:disabled').nth(i).or(result)).toBeVisible();
  }
  await expect(result).toBeVisible();
}

async function typeItPlain(page: Page) {
  await page.getByRole('button', { name: 'Type it plain' }).click();
  await expect(page.locator('[data-typing-surface]')).toBeFocused();
}

test.beforeEach(async ({ page }) => {
  await markSeen(page);
  await page.clock.install({ time: new Date('2026-12-10T18:00:00Z') });
});

test('saves the first daily, reveals the writer once, and shares without spoilers', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    localStorage.setItem('zt.settings', JSON.stringify({ autoAdvanceQuotes: true }));
    if (!localStorage.getItem('zt.daily')) {
      localStorage.setItem('zt.daily', JSON.stringify({ '2026-12-10': { prompt: { saved: 'prompt' } } }));
    }
  });
  const quoteRequests: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/quotes.json')) quoteRequests.push(request.url());
  });

  await open(page, '/daily/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Type it plain' })).toBeFocused();
  await page.keyboard.press('Enter');
  const passage = await readQuote(page);
  expect(passage).toBe(thursdayPassage);
  await expect(page.getByText('No. 1', { exact: true })).toBeVisible();
  await expect(page.getByText(author, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'New quote' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Custom text' })).toHaveCount(0);
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('newQuote'));
    window.dispatchEvent(new CustomEvent('loadCustomQuote', { detail: { text: 'Another passage.' } }));
  });
  expect(await readQuote(page)).toBe(passage);

  await typeQuote(page, passage);
  const guess = page.getByRole('region', { name: 'Guess the writer' });
  await expect(guess.getByRole('button')).toHaveCount(4);
  await expect(guess.getByRole('button').first()).toBeFocused();
  expect((await localJSON<DailyLog>(page, 'zt.daily'))?.[key]?.passage?.guess).toBeNull();
  await expect(page.getByText('Tao Te Ching')).toHaveCount(0);

  // Reload before guessing as well. The first run is already saved.
  await page.reload();
  await expect(guess.getByRole('button').first()).toBeFocused();
  const correct = guess.getByRole('button', { name: author });
  await page.keyboard.press((await correct.getAttribute('aria-keyshortcuts'))!);
  await expect(page.getByRole('region', { name: resultName })).toBeVisible();
  await expect(page.getByText('Tao Te Ching')).toBeVisible();
  await expect(page.getByText('tr. James Legge, 1891')).toBeVisible();
  await expect(page.getByRole('heading', { name: resultName })).toBeFocused();
  await expect(page.getByText(/A new passage tomorrow\. 12:00 AM local time\./u)).toBeVisible();
  await page.keyboard.press('Enter');
  await page.clock.fastForward(5000);
  expect(await readQuote(page)).toBe(passage);
  await expect(page.getByRole('region', { name: resultName })).toBeVisible();

  const calendar = page.getByRole('region', { name: 'Last 8 weeks' });
  await expect(calendar.locator('.daily-day')).toHaveCount(56);
  await expect(calendar.getByRole('link')).toHaveCount(1);
  const today = calendar.locator('[aria-current="date"]');
  await expect(today).toHaveAttribute('data-guessed', '');
  await expect(today).toHaveAccessibleName(/Writer on the 1st guess/u);
  await expect(today).toHaveAttribute('href', '#2026-12-10');
  await today.focus();
  await expect(calendar.getByText(author, { exact: false })).toBeVisible();

  const copy = page.getByRole('button', { name: 'Copy result' });
  await copy.click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const preview = page.getByRole('figure', { name: 'Share preview' });
  await expect(preview.getByRole('img', { name: /Typing rhythm/u })).toBeVisible();
  await expect(preview.getByText('slower')).toBeVisible();
  const share = await page.evaluate(() => navigator.clipboard.readText());
  expect(share.split('\n')).toEqual([
    'Zen Typer · Daily Passage No. 1 · 2026-12-10',
    expect.stringMatching(gridRow),
    expect.stringMatching(gridRow),
    'Writer on the 1st guess',
    expect.stringMatching(/^Slowest at word (?:[2-9]|10) of 10$/u),
    'https://zentype.jonathanrreed.com/daily/#2026-12-10',
  ]);
  expect(share).not.toMatch(/wpm|%/iu);
  expect(share).not.toContain(author);
  const excluded = passage.toLowerCase().match(/\b[a-z]{3,}\b/gu) ?? [];
  const sharedWords = share.toLowerCase().match(/\b[a-z]{3,}\b/gu) ?? [];
  for (const word of excluded) expect(sharedWords).not.toContain(word);

  const first = (await localJSON<DailyLog>(page, 'zt.daily'))?.[key]?.passage;
  expect(first).toMatchObject({ guess: 'right', tries: 1, practice: 0 });
  const expectedWord = passage.split(' ')[first!.slowest!.word - 1]!.replace(/[,.]$/u, '');
  await expect(page.locator('.daily-result-note em')).toHaveText(expectedWord);
  expect(first?.wpm).toBeGreaterThan(0);
  expect(first?.rhythm).toMatch(/^[▁▄█·]{10}$/u);
  const includeSpeed = page.getByRole('checkbox', { name: 'Include speed' });
  await expect(includeSpeed).not.toBeChecked();
  await includeSpeed.check();
  await expect(preview.getByText(`${first!.wpm} wpm, 100%`, { exact: true })).toBeVisible();
  await copy.click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`${first!.wpm} wpm, 100%`);
  await page.reload();
  await expect(copy).toBeVisible();
  await expect(includeSpeed).toBeChecked();
  await includeSpeed.uncheck();
  await expect(preview.getByText(/wpm/u)).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Type the quote shown here' })).toHaveCount(0);
  await expect(guess).toHaveCount(0);

  await page.getByRole('button', { name: 'Practice again' }).click();
  await expect(page.getByText('Practice', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Type the quote shown here' })).toBeFocused();
  await expect(page.locator('.daily-blank')).toHaveCount(0);
  await typeQuote(page, passage, 9);
  await expect(page.getByText(/^Practice run,/)).toBeVisible();
  const after = await localJSON<DailyLog>(page, 'zt.daily');
  expect(after?.[key]).toEqual({ prompt: { saved: 'prompt' }, passage: { ...first, practice: 1 } });
  expect(await localJSON(page, 'zt.history')).toHaveLength(2);
  expect(quoteRequests).toEqual([]);

  await open(page, '/quote/');
  await finishOneQuote(page);
  await expect(page.getByRole('link', { name: "Today's passage" })).toHaveCount(0);
});

test('opens a copied dated result in a fresh browser context after two months', async ({ page, context, browser, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, '/daily/');
  await typeItPlain(page);
  await typeQuote(page, thursdayPassage);
  await page.getByRole('region', { name: 'Guess the writer' }).getByRole('button', { name: author }).click();
  await page.getByRole('button', { name: 'Copy result' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const share = await page.evaluate(() => navigator.clipboard.readText());
  const url = new URL(share.split('\n').at(-1)!);

  const fresh = await browser.newContext({ timezoneId: 'America/Chicago' });
  try {
    const recipient = await fresh.newPage();
    await recipient.clock.install({ time: new Date('2027-02-10T18:00:00Z') });
    await open(recipient, `${baseURL}${url.pathname}${url.hash}`);
    await expect(recipient.getByText('No. 1', { exact: true })).toBeVisible();
    await expect(recipient.getByText(author, { exact: true })).toHaveCount(0);
    await typeItPlain(recipient);
    expect(await readQuote(recipient)).toBe(thursdayPassage);
  } finally {
    await fresh.close();
  }
});

test('opens the archive from an unplayed passage using only the keyboard', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-12-11T18:00:00Z'));
  await open(page, '/daily/');
  await page.keyboard.press('Tab');
  await expect(page.getByText('Passage archive')).toBeFocused();
  await page.keyboard.press('Enter');
  const calendar = page.getByRole('region', { name: 'Last 8 weeks' });
  await page.keyboard.press('Tab');
  await expect(calendar.getByRole('link', { name: /Dec 11, 2026/u })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(calendar.getByRole('link', { name: /Dec 10, 2026/u })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No. 1', { exact: true })).toBeVisible();
});

test('unlocks two clues, keeps wrong guesses across reload, and reveals after the third miss', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')),
    } });
  });
  await open(page, '/quote/');
  await finishOneQuote(page);
  await page.getByRole('link', { name: "Today's passage" }).click();
  await expect(page).toHaveURL(/\/daily\/$/u);
  await expect(page.getByRole('textbox', { name: 'Type the quote shown here' })).toBeFocused();
  await typeItPlain(page);
  await typeQuote(page, await readQuote(page));

  const guess = page.getByRole('region', { name: 'Guess the writer' });
  const wrong = guess.getByRole('button').filter({ hasNotText: author });
  const [place, work] = writerClues[author]!;
  const status = page.locator('.daily-stage > [role="status"].sr-only');
  const firstKey = (await wrong.nth(0).getAttribute('aria-keyshortcuts'))!;
  await page.keyboard.press(firstKey);
  await expect(wrong.nth(0)).toBeDisabled();
  await expect(page.locator('.daily-clues')).toHaveText(place);
  await expect(status).toHaveText(place);
  await expect(guess.locator('button:not(:disabled)').first()).toBeFocused();

  await page.keyboard.press(firstKey);
  await expect(status).toHaveText(place);
  await expect(guess.locator('button:disabled')).toHaveCount(1);
  await page.reload();
  await expect(wrong.nth(0)).toBeDisabled();
  await expect(guess.locator('button:not(:disabled)').first()).toBeFocused();
  await page.keyboard.press((await wrong.nth(1).getAttribute('aria-keyshortcuts'))!);
  await expect(status).toHaveText(work);
  await expect(page.locator('.daily-clues li')).toHaveText([place, work]);
  await expect(guess.locator('button:not(:disabled)')).toHaveCount(2);
  expect((await new AxeBuilder({ page }).include('.daily-stage').analyze()).violations).toEqual([]);

  await page.keyboard.press((await wrong.nth(2).getAttribute('aria-keyshortcuts'))!);
  await expect(guess).toHaveCount(0);
  await expect(page.getByText(author, { exact: true })).toBeVisible();
  await expect(page.locator('.daily-clues li')).toHaveText([place, work]);
  await expect(page.getByRole('heading', { name: resultName })).toBeFocused();
  expect((await localJSON<DailyLog>(page, 'zt.daily'))?.[key]?.passage).toMatchObject({ guess: 'wrong', tries: 3 });
  await page.getByRole('button', { name: 'Copy result' }).click();
  const selected = page.getByRole('textbox', { name: 'Result text' });
  await expect(selected).toBeFocused();
  const selectedText = await selected.evaluate((field: HTMLTextAreaElement) => field.value.slice(field.selectionStart, field.selectionEnd));
  expect(selectedText).toContain('Writer revealed\nSlowest at word');
  expect(selectedText).toContain('https://zentype.jonathanrreed.com/daily/#2026-12-10');
  expect(selectedText).not.toContain(author);
});

test('links yesterday and records an archive finish on the day it was typed', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-12-11T18:00:00Z'));
  await open(page, '/daily/');
  const todayText = await readQuote(page);
  await typeQuote(page, todayText);
  await revealWriter(page);

  const calendar = page.getByRole('region', { name: 'Last 8 weeks' });
  const yesterday = page.getByRole('link', { name: "Yesterday's passage" });
  await expect(yesterday).toHaveAttribute('href', '#2026-12-10');
  await expect(calendar.getByRole('link', { name: /Dec 10, 2026, No run/u })).toHaveAttribute('href', '#2026-12-10');
  await yesterday.click();
  await expect(page).toHaveURL(/\/daily\/#2026-12-10$/u);
  await expect(page.getByText('No. 1', { exact: true })).toBeVisible();
  await typeItPlain(page);
  const yesterdayText = await readQuote(page);
  expect(yesterdayText).not.toBe(todayText);
  await typeQuote(page, yesterdayText);
  await revealWriter(page);
  await expect(page.getByRole('link', { name: "Today's passage" })).toHaveAttribute('href', '/daily/');
  const log = await localJSON<DailyLog>(page, 'zt.daily');
  expect(log?.[key]?.passage).toMatchObject({ playedLate: true, finishedOn: '2026-12-11' });
  expect(log?.['2026-12-11']?.passage).toMatchObject({ playedLate: false, practice: 0 });
  const history = await localJSON<SessionRecord[]>(page, 'zt.history');
  expect(history?.map(run => run.date.slice(0, 10))).toEqual(['2026-12-11', '2026-12-11']);
  await calendar.locator('a[href="#2026-12-11"]').click();
  await expect(page).toHaveURL(/\/daily\/#2026-12-11$/u);
  await expect(page.getByText('No. 2', { exact: true })).toBeVisible();
  expect(await readQuote(page)).toBe(todayText);
});

test('reports future, impossible and pre-launch dates and links to today', async ({ page }) => {
  await page.goto('/daily/#2026-12-11');
  await expect(page.getByText('This passage arrives December 11, 2026 at 12:00 AM local time.')).toBeVisible();
  await expect(page.locator('[data-typing-surface]')).toHaveCount(0);
  const today = page.getByRole('link', { name: "Today's passage" });
  await expect(today).toBeVisible();

  await page.goto('/daily/#2026-11-31');
  await expect(page.getByText('This passage date is invalid.')).toBeVisible();
  await page.goto('/daily/#2026-12-09');
  await expect(page.getByText('The first passage arrives December 10, 2026.')).toBeVisible();
  await today.click();
  await expect(page).toHaveURL(/\/daily\/$/u);
  await expect(page.getByText('No. 1', { exact: true })).toBeVisible();
});

test('refreshes an idle page when it returns to the foreground after midnight', async ({ page }) => {
  await open(page, '/daily/');
  await expect(page.getByText('No. 1', { exact: true })).toBeVisible();
  await page.clock.setSystemTime(new Date('2026-12-11T06:00:00Z'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('No. 2', { exact: true })).toBeVisible();
  await expect(page.locator('[data-typing-surface]')).toBeFocused();
});

test('resumes the Thursday blank where the typist left it on reload', async ({ page }) => {
  await open(page, '/daily/');
  const start = thursdayPassage.indexOf('gradually');
  await typeQuote(page, `${thursdayPassage.slice(0, start)}slow`);
  await expectProgress(page, start);
  await page.reload();
  await expectProgress(page, start);
  const blank = page.locator('.daily-blank');
  await expect(blank).toHaveText('slow');
  await expect(page.locator('[data-typing-surface]')).toBeFocused();
  await typeQuote(page, 'ly ');
  await expect(blank.locator('.daily-blank-answer')).toHaveText('gradually');
  await typeQuote(page, thursdayPassage.slice(thursdayPassage.indexOf('become')));
  await revealWriter(page);
  await expect(page.getByText('You wrote slowly. The writer used gradually.')).toBeVisible();
  expect(await localJSON(page, 'zt.history')).toHaveLength(1);
});

test('keeps a Thursday blank over midnight, accepts a different word, and saves the finish on Friday', async ({ page }) => {
  await page.clock.setSystemTime(new Date('2026-12-11T05:59:50Z'));
  await open(page, '/daily/');
  const blank = page.locator('.daily-blank');
  const passage = page.locator('.passage-text');
  await expect(blank).toBeVisible();
  await expect(passage).not.toContainText('gradually');
  await typeQuote(page, thursdayPassage.slice(0, 5));
  await expectProgress(page, 5);
  await page.clock.fastForward(10_000);
  await expectProgress(page, 5);
  await expect(page.getByText('No. 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Thursday · one word is missing')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Type it plain' })).toHaveCount(0);
  const start = thursdayPassage.indexOf('gradually');
  await typeQuote(page, thursdayPassage.slice(5, start));
  await expect(blank).toHaveAttribute('data-current', '');
  await typeQuote(page, 'slowlt');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('y');
  await expectProgress(page, start);
  await expect(blank).toHaveText('slowly');
  await page.keyboard.press('Space');
  const nextWord = thursdayPassage.indexOf('become');
  await expectProgress(page, nextWord);
  await expect(blank.locator('.daily-blank-answer')).toHaveText('gradually');
  await typeQuote(page, thursdayPassage.slice(nextWord));
  await revealWriter(page);
  await expect(page.getByText(/A new passage tomorrow/u)).toHaveCount(0);
  expect((await localJSON<DailyLog>(page, 'zt.daily'))?.[key]?.passage)
    .toMatchObject({ playedLate: false, finishedOn: '2026-12-11', accuracy: 100, blank: { word: 'slowly', found: false } });
  await expect(page.getByText('You wrote slowly. The writer used gradually.')).toBeVisible();
  const preview = page.getByRole('figure', { name: 'Share preview' });
  await expect(preview).toContainText('Wrote my own word');
  await expect(preview).not.toContainText(/gradually|slowly/u);
  await page.getByRole('link', { name: "Today's passage" }).click();
  await expect(page.getByText('No. 2', { exact: true })).toBeVisible();
});

test('matches the blank without case and shows a still reveal under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/daily/');
  const nextWord = thursdayPassage.indexOf('become');
  await typeQuote(page, thursdayPassage.slice(0, nextWord).replace('gradually', 'GRADUALLY'));
  const blank = page.locator('.daily-blank');
  await expect(blank).toHaveAttribute('data-found', '');
  await expect(blank.locator('.daily-blank-answer')).toHaveCSS('animation-name', 'none');
  await typeQuote(page, thursdayPassage.slice(nextWord));
  const guess = page.getByRole('region', { name: 'Guess the writer' });
  const wrong = guess.getByRole('button').filter({ hasNotText: author });
  await wrong.nth(0).click();
  await expect(wrong.nth(0)).toBeDisabled();
  await wrong.nth(1).click();
  await expect(wrong.nth(1)).toBeDisabled();
  await guess.getByRole('button', { name: author }).click();
  await expect(page.getByText("You found the writer's word.")).toBeVisible();
  const preview = page.getByRole('figure', { name: 'Share preview' });
  await expect(preview).toContainText('Found the missing word');
  await expect(preview).toContainText('Writer on the 3rd guess');
  await expect(preview).not.toContainText(/gradually|Lao Tzu/iu);
});

test('keeps the result shareable when the browser blocks local storage', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Denied', 'SecurityError'); } });
    Object.defineProperty(navigator, 'locks', { value: {
      request: () => Promise.reject(new DOMException('Denied', 'SecurityError')),
    } });
  });
  await open(page, '/daily/');
  await typeItPlain(page);
  await typeQuote(page, await readQuote(page));
  await revealWriter(page);
  await expect(page.getByText('This run could not be saved in this browser.')).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Share preview' })).toContainText('/daily/#2026-12-10');
  await page.getByRole('button', { name: 'Copy result' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('/daily/#2026-12-10');
});

test('keeps each guess when a previously saved passage becomes read-only', async ({ page }) => {
  await open(page, '/daily/');
  await typeItPlain(page);
  await typeQuote(page, await readQuote(page));
  const guess = page.getByRole('region', { name: 'Guess the writer' });
  await expect(guess).toBeVisible();
  await page.evaluate(() => {
    const save = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'zt.daily') throw new DOMException('Full', 'QuotaExceededError');
      save.call(this, key, value);
    };
  });
  const wrong = guess.getByRole('button').filter({ hasNotText: author });
  await wrong.nth(0).click();
  await expect(wrong.nth(0)).toBeDisabled();
  await wrong.nth(1).click();
  await expect(wrong.nth(0)).toBeDisabled();
  await expect(wrong.nth(1)).toBeDisabled();
  await guess.getByRole('button', { name: author }).click();
  await expect(page.getByRole('figure', { name: 'Share preview' })).toContainText('Writer on the 3rd guess');
  await expect(page.getByText('This run could not be saved in this browser.')).toBeVisible();
});

test.describe('on a touch viewport', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('shares through the device, fits the mode links, and opens the next passage at midnight', async ({ page }) => {
    await page.clock.setSystemTime(new Date('2026-12-11T05:58:10Z'));
    await page.addInitScript(() => {
      localStorage.setItem('zt.daily', JSON.stringify({
        '2026-12-10': {
          passage: {
            id: 'lao-tzu-08', wpm: 72, accuracy: 98, seconds: 12, guess: 'right', rhythm: [68, 76], practice: 0,
            tries: 2, slowest: { word: 5, total: 10 }, blank: { word: 'slowly', found: false },
          },
        },
      }));
      Object.defineProperty(navigator, 'share', { value: ({ text }: ShareData) => {
        sessionStorage.setItem('shared', text ?? '');
        return Promise.resolve();
      } });
    });

    await page.goto('/daily/');
    const next = page.locator('.daily-next');
    await expect(next).toHaveText('A new passage tomorrow. 12:00 AM local time.');
    const modes = page.getByRole('navigation', { name: 'Mode' });
    const daily = modes.getByRole('link', { name: 'Daily' });
    await expect(daily).toHaveAttribute('aria-current', 'page');
    await expect(modes.getByRole('link')).toHaveText(['Quote', 'Zen', 'Daily']);
    const modeBounds = await modes.boundingBox();
    const actionBounds = await page.locator('.masthead-end').boundingBox();
    expect(modeBounds!.x + modeBounds!.width).toBeLessThan(actionBounds!.x);
    const before = await next.boundingBox();
    await page.getByRole('button', { name: 'Share', exact: true }).tap();
    const shared = await page.evaluate(() => sessionStorage.getItem('shared'));
    expect(shared).toContain('Writer on the 2nd guess\nSlowest at word 5 of 10\nWrote my own word');
    expect(shared).not.toMatch(/wpm|slowly|gradually/u);
    await page.clock.fastForward(60_000);
    await expect(next).toHaveText('A new passage tomorrow. 12:00 AM local time.');
    expect(await next.boundingBox()).toEqual(before);

    await page.clock.fastForward(60_000);
    await expect(page.getByText('No. 2', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tap to start typing' })).toBeVisible();
    await modes.getByRole('link', { name: 'Quote' }).tap();
    await expect(page).toHaveURL(/\/quote\/$/u);
    const quoteNav = page.getByRole('navigation', { name: 'Mode' });
    await expect(quoteNav.getByRole('link', { name: 'Quote' })).toHaveAttribute('aria-current', 'page');
    expect((await quoteNav.boundingBox())!.x + (await quoteNav.boundingBox())!.width)
      .toBeLessThan((await page.locator('.masthead-end').boundingBox())!.x);
  });
});
