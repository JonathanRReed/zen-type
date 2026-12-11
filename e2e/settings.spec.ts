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
  const again = await openSettings(page);
  await expect(again.getByRole('tab', { name: 'Quote' })).toHaveAttribute('aria-selected', 'true');
  await expect(again.getByRole('button', { name: 'Short', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('backup downloads a file that restores', async ({ page }) => {
  await page.clock.install();
  await open(page, '/quote/');
  await finishOneQuote(page);
  const dialog = await openSettings(page, 'Your data');

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Back up everything' }).click();
  const download = await downloadPromise;
  await expect(dialog.getByRole('button', { name: 'Exported' })).toBeVisible();
  expect(download.suggestedFilename()).toMatch(/^zen-typer-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  const backup = JSON.parse(readFileSync(path!, 'utf-8'));
  expect(backup.app).toBe('zen-typer');
  expect(backup.history).toHaveLength(1);
  expect(backup.settings.theme).toBeTruthy();

  await dialog.getByRole('button', { name: 'Reset stats' }).click();
  await dialog.getByRole('button', { name: 'Undo reset' }).click();
  await page.clock.fastForward(8000);
  expect(await localJSON<unknown[]>(page, 'zt.history')).toHaveLength(1);

  await dialog.getByRole('button', { name: 'Reset stats' }).click();
  await page.clock.fastForward(8000);
  await expect.poll(() => localJSON<unknown[]>(page, 'zt.history')).toEqual([]);

  await page.setInputFiles('input[type="file"]', {
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(dialog.getByText('Restored settings, 1 session, and 0 drafts.')).toBeVisible();
  expect(await localJSON<unknown[]>(page, 'zt.history')).toHaveLength(1);
});

test('theme previews load and the arrow keys follow the two-column gallery', async ({ page }) => {
  await open(page, '/quote/');
  const toggle = page.getByRole('button', { name: /theme, toggle theme/ });
  await toggle.click();
  const menu = page.getByRole('menu', { name: 'Color themes' });
  const previews = menu.locator('img');
  await expect(previews).toHaveCount(10);
  await previews.evaluateAll(images => Promise.all(images.map(image => image.decode())));
  for (const [key, name] of [['ArrowRight', 'Cosmic'], ['ArrowDown', 'Ocean'], ['ArrowLeft', 'Aurora'], ['ArrowUp', 'Void']] as const) {
    await page.keyboard.press(key);
    await expect(menu.getByRole('button', { name })).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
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

test('data errors settle on screen and permanent deletion can be cancelled', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      if (name === 'ZenTypeDrafts') throw new DOMException('Blocked for test', 'SecurityError');
      return open.call(this, name, version);
    };
  });
  await open(page, '/quote/');
  const dialog = await openSettings(page, 'Your data');
  await dialog.getByRole('button', { name: 'Back up everything' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(/Could not export the backup/);
  await expect(dialog.getByRole('button', { name: 'Back up everything' })).toBeEnabled();

  const file = dialog.locator('input[type="file"]');
  await file.setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('no') });
  await expect(dialog.getByRole('alert')).toHaveText('That file is not valid JSON.');

  await page.evaluate(() => { FileReader.prototype.readAsText = () => {}; });
  await file.setInputFiles({ name: 'slow.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(dialog.getByRole('button', { name: 'Restoring…' })).toBeDisabled();
  await page.clock.fastForward(5000);
  await expect(dialog.getByRole('alert')).toHaveText('The backup took too long to read. Choose the file again.');

  await dialog.getByRole('button', { name: 'Delete all data' }).click();
  await expect(dialog.getByText('This cannot be undone.', { exact: false })).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Delete permanently' })).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Delete all data' }).click();
  await dialog.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(/Could not delete all data/);
  await expect(dialog).toBeVisible();
});

test('Settings reopens the last section and restores its scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 500 });
  await open(page, '/quote/');
  const dialog = await openSettings(page, 'Quote');
  const sheet = dialog.getByRole('tabpanel');
  const before = await sheet.evaluate(async node => {
    const scrolled = new Promise<void>(resolve => node.addEventListener('scroll', () => resolve(), { once: true }));
    node.scrollTop = 170;
    await scrolled;
    return node.scrollTop;
  });
  expect(before).toBeGreaterThan(0);
  await expect.poll(() => sheet.evaluate(node => node.scrollTop)).toBe(before);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(dialog.getByRole('tab', { name: 'Quote' })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => sheet.evaluate(node => node.scrollTop)).toBe(before);
});
