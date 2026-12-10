import { expect, test } from '@playwright/test';
import { finishOneQuote, localJSON, markSeen, open, readQuote, typeQuote } from './helpers';
import type { DailyLog } from '../src/utils/daily';

test.use({ timezoneId: 'America/Chicago' });

const key = '2026-12-10';
const author = 'Lao Tzu';

test.beforeEach(async ({ page }) => {
  await markSeen(page);
  await page.clock.install({ time: new Date('2026-12-10T18:00:00Z') });
});

test('saves the first daily, reveals the writer once, and shares without spoilers', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(() => {
    if (!localStorage.getItem('zt.daily')) {
      localStorage.setItem('zt.daily', JSON.stringify({ '2026-12-10': { prompt: { saved: 'prompt' } } }));
    }
  });
  const quoteRequests: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/quotes.json')) quoteRequests.push(request.url());
  });

  await open(page, '/daily/');
  const passage = await readQuote(page);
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
  await expect(page.getByRole('region', { name: 'Daily Passage result' })).toBeVisible();
  await expect(page.getByText('Tao Te Ching')).toBeVisible();
  await expect(page.getByText('tr. James Legge, 1891')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Daily Passage result' })).toBeFocused();
  await expect(page.getByText(/next passage arrives at midnight, in 12 hours/)).toBeVisible();

  const calendar = page.getByRole('region', { name: 'Last 8 weeks' });
  await expect(calendar.getByRole('button')).toHaveCount(56);
  const today = calendar.locator('[aria-current="date"]');
  await expect(today).toHaveAttribute('data-guessed', '');
  await today.focus();
  await expect(calendar.getByText(author, { exact: false })).toBeVisible();

  const copy = page.getByRole('button', { name: 'Copy result' });
  await copy.click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  const share = await page.evaluate(() => navigator.clipboard.readText());
  expect(share.split('\n')).toEqual([
    'Zen Typer daily No. 1',
    expect.stringMatching(/^\d+ wpm, 100%, writer guessed$/u),
    expect.stringMatching(/^[▁▂▃▄▅▆▇█]{1,12}$/u),
    'zentype.jonathanrreed.com/daily',
  ]);
  expect(share).not.toContain(author);
  const excluded = passage.toLowerCase().match(/\b[a-z]{3,}\b/gu) ?? [];
  const sharedWords = share.toLowerCase().match(/\b[a-z]{3,}\b/gu) ?? [];
  for (const word of excluded) expect(sharedWords).not.toContain(word);

  const first = (await localJSON<DailyLog>(page, 'zt.daily'))?.[key]?.passage;
  expect(first).toMatchObject({ guess: 'right', practice: 0 });
  expect(first?.wpm).toBeGreaterThan(0);
  expect(first?.rhythm.some(speed => speed > 0)).toBe(true);
  await page.reload();
  await expect(copy).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Type the quote shown here' })).toHaveCount(0);
  await expect(guess).toHaveCount(0);

  await page.getByRole('button', { name: 'Practice again' }).click();
  await expect(page.getByText('Practice', { exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Type the quote shown here' })).toBeFocused();
  await typeQuote(page, passage, 9);
  await expect(page.getByText(/^Practice run,/)).toBeVisible();
  const after = await localJSON<DailyLog>(page, 'zt.daily');
  expect(after?.[key]).toEqual({ prompt: { saved: 'prompt' }, passage: { ...first, practice: 1 } });
  expect(await localJSON(page, 'zt.history')).toHaveLength(1);
  expect(quoteRequests).toEqual([]);

  await open(page, '/quote/');
  await finishOneQuote(page);
  await expect(page.getByRole('link', { name: "Today's passage" })).toHaveCount(0);
});

test('an incorrect guess reveals the writer and a blocked clipboard selects the share text', async ({ page }) => {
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
  await typeQuote(page, await readQuote(page));

  const guess = page.getByRole('region', { name: 'Guess the writer' });
  await guess.getByRole('button').filter({ hasNotText: author }).first().click();
  await expect(guess).toHaveCount(0);
  await expect(page.getByText(author, { exact: true })).toBeVisible();
  expect((await localJSON<DailyLog>(page, 'zt.daily'))?.[key]?.passage?.guess).toBe('wrong');
  await page.getByRole('button', { name: 'Copy result' }).click();
  const selected = page.getByRole('textbox', { name: 'Result text' });
  await expect(selected).toBeFocused();
  expect(await selected.evaluate((field: HTMLTextAreaElement) => field.value.slice(field.selectionStart, field.selectionEnd)))
    .toContain('writer revealed');
});

test.describe('on a touch viewport', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('shares through the device and updates the next passage at local midnight', async ({ page }) => {
    await page.clock.setSystemTime(new Date('2026-12-11T05:58:10Z'));
    await page.addInitScript(() => {
      localStorage.setItem('zt.daily', JSON.stringify({
        '2026-12-10': {
          passage: { id: 'lao-tzu-08', wpm: 72, accuracy: 98, seconds: 12, guess: 'right', rhythm: [68, 76], practice: 0 },
        },
      }));
      Object.defineProperty(navigator, 'share', { value: ({ text }: ShareData) => {
        sessionStorage.setItem('shared', text ?? '');
        return Promise.resolve();
      } });
    });

    await page.goto('/daily/');
    const next = page.locator('.daily-next');
    await expect(next).toContainText('in 2 minutes');
    const before = await next.boundingBox();
    await page.getByRole('button', { name: 'Share', exact: true }).tap();
    expect(await page.evaluate(() => sessionStorage.getItem('shared'))).toContain('72 wpm, 98%, writer guessed');
    await page.clock.fastForward(60_000);
    await expect(next).toContainText('in 1 minute');
    expect(await next.boundingBox()).toEqual(before);

    await page.clock.fastForward(60_000);
    await page.getByRole('button', { name: "Start today's passage" }).tap();
    await expect(page.getByText('No. 2', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tap to start typing' })).toBeVisible();
  });
});
