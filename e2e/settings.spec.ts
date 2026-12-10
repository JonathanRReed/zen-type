import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { localJSON, markSeen, finishOneQuote, readQuote, open } from './helpers';

test.beforeEach(async ({ page }) => {
  await markSeen(page);
});

async function openSettings(page: Page, tab?: string) {
  await page.keyboard.press('Escape');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Paused', exact: true })).toBeVisible();
  const settingsButton = dialog.getByRole('button', { name: 'Settings', exact: true });
  await expect(settingsButton).toBeEnabled();
  // Keep the normal stability/hit-testing checks; never force this click.
  await settingsButton.click();
  await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();
  if (tab) await dialog.getByRole('tab', { name: tab }).click();
  return dialog;
}

test('quote filters persist and take effect', async ({ page }) => {
  await open(page, '/quote/');
  const dialog = await openSettings(page, 'Quote');
  await dialog.getByRole('button', { name: 'Short', exact: true }).click();
  await dialog.getByRole('button', { name: 'Stoic', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Short', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  const settings = await localJSON<{ quoteLengths: string[]; quoteTags: string[] }>(page, 'zt.settings');
  expect(settings?.quoteLengths).toEqual(['short']);
  expect(settings?.quoteTags).toEqual(['stoic']);

  // Every new quote should now be short.
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'New quote' }).click();
    await page.waitForTimeout(150);
    expect((await readQuote(page)).length).toBeLessThanOrEqual(60);
  }

  await page.reload();
  const again = await openSettings(page, 'Quote');
  await expect(again.getByRole('button', { name: 'Short', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('backup downloads a file that restores', async ({ page }) => {
  await open(page, '/quote/');
  await finishOneQuote(page);
  const dialog = await openSettings(page, 'Your data');

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Back up everything' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^zen-typer-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  const backup = JSON.parse(readFileSync(path!, 'utf-8'));
  expect(backup.app).toBe('zen-typer');
  expect(backup.history).toHaveLength(1);
  expect(backup.settings.theme).toBeTruthy();

  page.once('dialog', d => d.accept());
  await dialog.getByRole('button', { name: 'Reset stats' }).click();
  await expect.poll(() => localJSON<unknown[]>(page, 'zt.history')).toEqual([]);

  await page.setInputFiles('input[type="file"]', {
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(dialog.getByText(/Restored 1 sessions/)).toBeVisible();
  expect(await localJSON<unknown[]>(page, 'zt.history')).toHaveLength(1);
});

test('theme choice persists and repaints the ambient scene', async ({ page }) => {
  await open(page, '/zen/');
  await page.getByRole('button', { name: /theme, toggle theme/ }).click();
  await page.getByRole('menu', { name: 'Color themes' }).getByRole('button', { name: 'Clay' }).click();
  await expect(page.locator('html')).toHaveClass(/theme-clay/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/theme-clay/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f2eee5');
  const canvas = page.locator('canvas.ambient-layer');
  await expect(canvas).toHaveCount(1);
  // SwiftShader gives headless Chromium a working WebGL2; the class means a
  // frame was drawn. Fall back gracefully if the runner has no GL at all.
  const ready = await canvas.evaluate(el => new Promise<boolean>(resolve => {
    const t = setTimeout(() => resolve(el.classList.contains('is-ready')), 5000);
    const obs = new MutationObserver(() => { if (el.classList.contains('is-ready')) { clearTimeout(t); resolve(true); } });
    obs.observe(el, { attributes: true });
    if (el.classList.contains('is-ready')) { clearTimeout(t); resolve(true); }
  }));
  const hasGl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
  if (hasGl) expect(ready).toBe(true);
});

test('settings are reachable by keyboard: arrows move between tabs', async ({ page }) => {
  await open(page, '/quote/');
  const dialog = await openSettings(page);
  await dialog.getByRole('tab', { name: 'Look' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('tab', { name: 'Quote' })).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('tab', { name: 'Quote' })).toBeFocused();
  await expect(dialog.getByRole('group', { name: 'Quote length' })).toBeVisible();
});
