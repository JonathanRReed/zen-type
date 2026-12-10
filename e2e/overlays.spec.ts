import { test, expect } from '@playwright/test';
import { finishOneQuote, markSeen, open, readQuote } from './helpers';

test.beforeEach(async ({ page }) => {
  await markSeen(page);
});

test('Escape opens the pause menu, Tab stays inside it, Escape closes it', async ({ page }) => {
  await open(page, '/quote/');
  await page.keyboard.press('Escape');
  const dialog = page.getByRole('dialog', { name: 'Paused' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Resume' })).toBeVisible();

  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
    expect(inside).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Type the quote shown here')).toBeFocused();
});

test('Progress is empty at first and fills in after a quote', async ({ page }) => {
  await open(page, '/quote/');
  await page.evaluate(() => new Promise<void>(resolve => {
    const observer = new MutationObserver(() => {
      if (!document.getElementById('progress-title')) return;
      observer.disconnect();
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      resolve();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    window.dispatchEvent(new CustomEvent('toggleProgress', { detail: true }));
  }));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Control+p');
  const dialog = page.getByRole('dialog', { name: 'Progress' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Nothing here yet');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await finishOneQuote(page);
  await page.getByRole('button', { name: 'Progress' }).click();
  const filled = page.getByRole('dialog', { name: 'Progress' });
  await expect(filled).toBeVisible();
  await expect(filled).toContainText('Days practiced');
  await expect(filled).toContainText('Recent');
  await expect(filled).toContainText('latest 500 sessions');
  await expect(filled.locator('.progress-cell.level-4')).toHaveCount(1);

  await page.setViewportSize({ width: 390, height: 500 });
  const sheet = filled.locator('.progress-sheet');
  const before = await sheet.evaluate(node => { node.scrollTop = node.scrollHeight; return node.scrollTop; });
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(filled).toHaveCount(0);
  await page.keyboard.press('Control+p');
  await expect.poll(() => sheet.evaluate(node => node.scrollTop)).toBe(before);
});

test('Notes and drafts open with Ctrl+D and close with Escape', async ({ page }) => {
  await open(page, '/zen/');
  await page.keyboard.press('Control+d');
  await expect(page.getByRole('dialog').first()).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('custom text survives Escape and normalizes a paste at the limit', async ({ page }) => {
  await open(page, '/quote/');
  const custom = page.getByRole('button', { name: 'Custom text' });
  await custom.click();
  const dialog = page.getByRole('dialog', { name: 'Type your own text' });
  const field = dialog.getByRole('textbox', { name: 'Text to practice' });
  await expect(dialog.getByRole('button', { name: 'Start typing' })).toBeDisabled();
  await expect(dialog.getByRole('status')).toHaveText('Enter text to start.');
  const padded = '  Plain “words”\n' + ' '.repeat(1600) + 'again.';
  await field.fill(padded);
  await expect(dialog.getByRole('status')).toHaveText('3 words, 20 / 1,200 characters');
  await page.keyboard.press('Escape');
  await custom.click();
  await expect(field).toHaveValue(padded);
  await field.fill('word '.repeat(1000));
  await expect(dialog.getByRole('status')).toHaveText('Trimmed to fit the 1,200 character limit.');
  await field.press('Control+Enter');
  await expect(dialog).toHaveCount(0);
  expect((await readQuote(page)).length).toBeLessThanOrEqual(1200);
  await custom.click();
  await expect(field).toHaveValue('');
});

test('draft actions answer in place and deletion can be undone after closing', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.install();
  await open(page, '/zen/');
  await page.keyboard.press('Control+d');
  const dialog = page.getByRole('dialog', { name: 'Notes and drafts' });
  await dialog.getByRole('button', { name: 'New draft', exact: true }).click();
  await expect(dialog.getByRole('list', { name: 'Drafts' }).getByRole('button')).toContainText('New draft');
  await dialog.getByRole('textbox', { name: 'Draft title' }).fill('Morning page');
  const editor = dialog.getByRole('textbox', { name: 'Draft editor' });
  await editor.fill('A line I want to keep.');
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('A line I want to keep.');

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download' }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('morning_page.md');
  await expect(dialog.getByRole('button', { name: 'Exported' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Find', exact: true }).click();
  const find = dialog.getByRole('searchbox', { name: 'Find in draft' });
  await find.fill('missing');
  await expect(dialog.getByRole('status')).toHaveText('No matches for “missing”.');
  await dialog.getByRole('button', { name: 'Match case' }).click();
  await page.keyboard.press('Escape');
  await expect(find).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Delete draft', exact: true }).click();
  await expect(dialog.getByRole('list', { name: 'Drafts' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+d');
  await dialog.getByRole('button', { name: 'Undo delete' }).click();
  await expect(editor).toHaveValue('A line I want to keep.');
  await dialog.getByRole('button', { name: 'Find', exact: true }).click();
  await expect(find).toHaveValue('missing');
  await expect(dialog.getByRole('button', { name: 'Match case' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  await page.evaluate(() => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      if (this.name === 'drafts') throw new DOMException('Blocked for test', 'SecurityError');
      return remove.call(this, key);
    };
    window.addEventListener('allowDraftWrites', () => { IDBObjectStore.prototype.delete = remove; }, { once: true });
  });
  await dialog.getByRole('button', { name: 'Delete all drafts' }).click();
  await page.clock.fastForward(8000);
  await expect(dialog.getByRole('alert')).toHaveText('Could not delete drafts. Try again.');
  await expect(editor).toHaveValue('A line I want to keep.');
  await page.evaluate(() => window.dispatchEvent(new Event('allowDraftWrites')));

  await dialog.getByRole('button', { name: 'Delete all drafts' }).click();
  await page.clock.fastForward(8000);
  await expect(dialog.getByText('Draft deleted.')).toBeVisible();
  await page.reload();
  await expect(page.locator('html[data-app-ready="1"]')).toHaveCount(1);
  await page.keyboard.press('Control+d');
  await expect(dialog.getByText('Drafts you write here or in Zen mode appear in this list.')).toBeVisible();
  await expect(dialog.getByRole('list', { name: 'Drafts' })).toHaveCount(0);
});

test('stalled draft loading ends in an error and retries after storage returns', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      const request = open.call(this, name, version);
      if (name !== 'ZenTypeDrafts') return request;
      const success = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')!;
      // Withhold success until the test releases the real browser request.
      Object.defineProperty(request, 'onsuccess', {
        set(handler) {
          window.addEventListener('resumeDraftStorage', () => {
            success.set!.call(request, handler);
            if (request.readyState === 'done') request.dispatchEvent(new Event('success'));
          }, { once: true });
        },
      });
      return request;
    };
  });
  await open(page, '/zen/');
  await page.keyboard.press('Control+d');
  const dialog = page.getByRole('dialog', { name: 'Notes and drafts' });
  await expect(dialog.getByRole('status')).toHaveText('Loading drafts…');
  await page.clock.fastForward(5000);
  await expect(dialog.getByRole('alert')).toHaveText('Could not read drafts from browser storage.');
  await page.evaluate(() => window.dispatchEvent(new Event('resumeDraftStorage')));
  await dialog.getByRole('button', { name: 'Retry loading drafts' }).click();
  await expect(dialog.getByRole('button', { name: 'New draft', exact: true })).toBeEnabled();
});

test('clipboard timeout leaves the draft open and offers a manual way to copy', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => new Promise(() => {});
  });
  await open(page, '/zen/');
  await page.keyboard.press('Control+d');
  const dialog = page.getByRole('dialog', { name: 'Notes and drafts' });
  await dialog.getByRole('button', { name: 'New draft', exact: true }).click();
  const editor = dialog.getByRole('textbox', { name: 'Draft editor' });
  await editor.fill('Keep this line.');
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Copying…' })).toBeDisabled();
  await page.clock.fastForward(3000);
  await expect(dialog.getByRole('alert')).toHaveText(/Select the text and copy it from the editor/);
  await expect(editor).toHaveValue('Keep this line.');
});
