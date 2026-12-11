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
  await expect.poll(async () => (await draftBodies(page)).map(d => d.body)).toEqual(['a quiet line ']);
});

test('the breathing ring stops drawing under reduced motion and restarts on return', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('zt.settings', JSON.stringify({ breath: true }));
    const proto = CanvasRenderingContext2D.prototype;
    const clear = proto.clearRect;
    proto.clearRect = function (...args) {
      if (this.canvas.classList.contains('zen-canvas')) {
        const data = this.canvas.dataset;
        data.frames = String(Number(data.frames ?? 0) + 1);
      }
      clear.apply(this, args);
    };
  });
  await page.clock.install();
  await open(page, '/zen/');
  const canvas = page.locator('.zen-canvas');
  const frames = async () => Number(await canvas.getAttribute('data-frames'));
  await expect.poll(frames).toBeGreaterThan(2);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  await page.clock.runFor(64);
  const stopped = await frames();
  await page.clock.runFor(1200);
  expect(await frames()).toBe(stopped);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.resume();
  await expect.poll(frames).toBeGreaterThan(stopped + 2);
});

test('a committed scene word leaves a brief still tint with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await open(page, '/zen/');
  const tint = page.locator('.zen-echo-still');
  await page.keyboard.insertText('SnOw');
  await expect(tint).toHaveCount(0);
  await page.keyboard.press(',');
  await expect(tint).toBeVisible();
  await expect(tint).toHaveCSS('animation-name', 'none');
  await page.clock.fastForward(800);
  await expect(tint).toHaveCount(0);
  await page.keyboard.insertText('snows ');
  await expect(tint).toHaveCount(0);
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('SnOw,snows ');
});

test('a scene echo keeps its afterglow through a burst of ordinary words', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    localStorage.setItem('zt.settings', JSON.stringify({ theme: 'Void' }));
    const gl = WebGL2RenderingContext.prototype;
    const locations = new WeakSet<WebGLUniformLocation>();
    const getUniform = gl.getUniformLocation;
    gl.getUniformLocation = function (program, name) {
      const location = getUniform.call(this, program, name);
      if (location && name === 'uRippleMeta') locations.add(location);
      return location;
    };
    const upload = gl.uniform4fv;
    gl.uniform4fv = function (location, values, offset, length) {
      if (location && locations.has(location)) {
        document.documentElement.dataset.echoAfterglow = String([3, 7, 11, 15].some(i => values[i] === 4));
      }
      upload.call(this, location, values, offset, length);
    };
  });
  await open(page, '/zen/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-echo-afterglow', 'false');
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
  const drawnAfterglow = async () => {
    await page.clock.runFor(32);
    return html.getAttribute('data-echo-afterglow');
  };
  await page.keyboard.insertText('bell ');
  await expect.poll(drawnAfterglow).toBe('true');
  for (const word of ['one ', 'two ', 'three ', 'four ', 'five ']) await page.keyboard.insertText(word);
  await expect.poll(drawnAfterglow).toBe('true');
  await page.clock.fastForward(1_100);
  await expect.poll(drawnAfterglow).toBe('false');
});

test('Backspace brings back the last drifting word and rolls back an already saved commit', async ({ page }) => {
  await open(page, '/zen/');
  const input = page.getByLabel('Free-flow typing input');
  await page.keyboard.insertText('hold ');
  await page.keyboard.insertText('lantern');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('hold lantern\n');

  await page.keyboard.press('Backspace');
  await expect(input).toHaveValue('lantern');
  await expect(page.getByText('Brought back: lantern')).toBeAttached();
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('hold ');

  await page.keyboard.press(',');
  await expect(input).toHaveValue('');
  await page.keyboard.press('Control+z');
  await expect(input).toHaveValue('lantern');
  await page.keyboard.press('End');
  await page.keyboard.insertText('s ');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('hold lanterns ');
});

test('spelling with an IME holds punctuation until composition ends', async ({ page }) => {
  await open(page, '/zen/');
  const input = page.getByLabel('Free-flow typing input');
  const ime = await page.context().newCDPSession(page);
  await ime.send('Input.imeSetComposition', { text: 'あかり,', selectionStart: 4, selectionEnd: 4 });
  await expect(input).toHaveValue('あかり,');
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(input).toHaveValue('あかり,');
  await ime.send('Input.insertText', { text: 'あかり,' });
  await expect(input).toHaveValue('');
  await page.keyboard.press('Meta+z');
  await expect(input).toHaveValue('あかり');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('あかり\n');
});

test('Done for now saves the unfinished word and opens the exact draft', async ({ page }) => {
  await open(page, '/zen/');
  await page.keyboard.insertText('paper ');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('paper ');
  const activeId = await page.evaluate(() => localStorage.getItem('zt.activeDraft'));
  await page.evaluate(async () => {
    const req = indexedDB.open('ZenTypeDrafts');
    const db = await new Promise<IDBDatabase>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
    const tx = db.transaction('drafts', 'readwrite');
    const now = Date.now();
    tx.objectStore('drafts').add({ id: 'other', title: 'Other draft', body: 'Unrelated writing', createdAt: now, updatedAt: now + 60_000 });
    localStorage.setItem('zt.activeDraft', 'other');
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  });
  await page.keyboard.insertText('lantern');
  const finish = page.getByRole('button', { name: 'Done for now' });
  await finish.focus();
  await finish.press('Enter');
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  await expect(page.getByLabel('Draft editor')).toHaveValue('paper lantern');
  expect(await page.evaluate(() => localStorage.getItem('zt.activeDraft'))).toBe(activeId);
  expect((await draftBodies(page)).map(d => d.body).sort()).toEqual(['Unrelated writing', 'paper lantern']);
});

test('a stalled draft write times out and Done for now retries the same text', async ({ page }) => {
  await open(page, '/zen/');
  await page.keyboard.insertText('paper ');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('paper ');
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      IDBObjectStore.prototype.put = put;
      if (this.name === 'drafts') return {} as IDBRequest;
      return put.apply(this, args);
    };
  });
  await page.keyboard.insertText('lantern');
  await page.evaluate(() => window.dispatchEvent(new Event('zenFinishSitting')));
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Could not finish saving your draft');
  await expect(page.getByLabel('Draft editor')).toHaveCount(0);
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByLabel('Draft editor')).toHaveValue('paper lantern');
});

test('a recent draft is offered on return, and Start blank keeps it separate', async ({ page }) => {
  await open(page, '/zen/');
  await page.keyboard.insertText('paper lantern');
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByLabel('Draft editor')).toHaveValue('paper lantern');

  await open(page, '/zen/');
  const offer = page.getByRole('group', { name: 'Return to a draft' });
  await expect(offer.getByRole('button', { name: /Continue Zen session, .*\(2 words\)/ })).toBeVisible();
  await expect(offer).not.toContainText('paper lantern');
  await offer.getByRole('button', { name: 'Start blank' }).click();
  const input = page.getByLabel('Free-flow typing input');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('');
  await expect(offer).toHaveCount(0);

  await page.keyboard.insertText('another draft');
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByLabel('Draft editor')).toHaveValue('another draft');
  expect((await draftBodies(page)).map(d => d.body).sort()).toEqual(['another draft', 'paper lantern']);
});

test('continuing keeps the earlier text whole through take-back and recommit', async ({ page }) => {
  await open(page, '/zen/');
  await page.keyboard.insertText('paper ');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('paper ');

  await open(page, '/zen/');
  await page.getByRole('button', { name: /Continue Zen session/ }).click();
  await page.keyboard.insertText('lantern.');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('paper \n\nlantern.');
  await page.keyboard.press('Backspace');
  await expect(page.getByLabel('Free-flow typing input')).toHaveValue('lantern');
  await expect.poll(async () => (await draftBodies(page))).toMatchObject([{ body: 'paper ' }]);
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByLabel('Draft editor')).toHaveValue('paper \n\nlantern');
});

test('Backspace and undo leave the draft alone after its mark fades', async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => localStorage.setItem('zt.settings', JSON.stringify({ fadeSec: 2 })));
  await open(page, '/zen/');
  await page.keyboard.insertText('ink ');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('ink ');
  // The mark lasts at most two seconds plus 0.3 seconds per character.
  await page.clock.fastForward(3100);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('Free-flow typing input')).toHaveValue('');
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByLabel('Draft editor')).toHaveValue('ink ');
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
    try {
      if (!db.objectStoreNames.contains('drafts')) return [];
      const tx = db.transaction('drafts', 'readonly');
      return await new Promise<Array<{ title: string; body: string }>>((resolve, reject) => {
        const r = tx.objectStore('drafts').getAll();
        r.onsuccess = () => resolve(r.result as Array<{ title: string; body: string }>);
        r.onerror = () => reject(r.error);
      });
    } finally {
      db.close();
    }
  });
}

type DailyStore = Record<string, { prompt?: {
  index: number; words: number; draftId?: string; doneAt?: number; dismissed?: boolean; deepest?: { word: string; rank: number };
} }>;

test('choosing the prompt on a first visit clears the hint covering it', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL });
  try {
    await open(page, '/zen/');
    const hint = page.getByRole('button', { name: 'Dismiss hint' });
    await expect(hint).toBeVisible();
    await page.getByRole('button', { name: 'Write to this' }).click();
    await expect(page.locator('.daily-prompt-text')).toBeVisible();
    await expect(hint).toBeHidden();
  } finally {
    await page.close();
  }
});

test("the prompt reveals the deepest word at 100 words and keeps it on reopen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const listRequests: string[] = [];
  page.on('request', request => {
    if (request.url().endsWith('/word-lists/en-v1.txt')) listRequests.push(request.url());
  });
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
  for (let i = 60; i < 99; i++) await page.keyboard.insertText(`word${i} `);
  expect(listRequests).toHaveLength(0);
  await page.keyboard.insertText('chrysalis ');
  await page.keyboard.insertText('veryimprobabletypo');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('word101 ');
  await expect(goal).toContainText('102 words');
  await expect(goal).toHaveAttribute('data-done', 'true');
  await expect(page.getByRole('status').filter({ hasText: "100 words on today's prompt." })).toBeVisible();
  const deepest = page.getByRole('button', { name: 'Deepest word today: chrysalis' });
  await expect(deepest).toBeVisible();
  expect(listRequests).toHaveLength(1);
  await deepest.click();
  await expect(page.getByText('About 45,146th most common in English.')).toBeVisible();
  const note = page.getByText("Tomorrow's prompt arrives at midnight.");
  await expect(note).toBeVisible();

  const daily = await localJSON<DailyStore>(page, 'zt.daily');
  const day = Object.values(daily ?? {})[0]?.prompt;
  expect(day).toMatchObject({ words: 102, deepest: { word: 'chrysalis', rank: 45_146 } });
  expect(day?.doneAt).toBeGreaterThan(0);
  // The draft is titled with the date and the prompt, and holds the words.
  await expect.poll(async () => (await draftBodies(page)).find(d => d.title.endsWith(promptText))?.body.trim().split(/\s+/).length ?? 0).toBe(102);

  await page.reload();
  await expect(page.locator('html[data-app-ready="1"]')).toHaveCount(1, { timeout: 15_000 });
  const returnOffer = page.getByRole('group', { name: 'Return to a draft' });
  await expect(goal).toHaveCount(0);
  await returnOffer.getByRole('button', { name: /Continue .*\(102 words\)/ }).click();
  await expect(goal).toHaveAttribute('data-done', 'true');
  await expect(goal).toContainText('102 words');
  await expect(note).toBeVisible();
  await expect(deepest).toBeVisible();
  expect(listRequests).toHaveLength(1);
  await expect(page.locator('.daily-prompt-text')).toHaveText(promptText);
  await expect(offer).toHaveCount(0);
  // The arc is full and stays full.
  const scale = await goal.locator('i').evaluate(el => (el as HTMLElement).style.transform);
  expect(scale).toBe('scaleX(1)');

  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('list', { name: 'Drafts' })).toContainText('Deepest word: chrysalis');
});

for (const listUnavailable of [false, true]) {
  test(`the prompt milestone survives when ${listUnavailable ? 'the word list fails' : 'deepest word is off'}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (!listUnavailable) {
      await page.addInitScript(() => localStorage.setItem('zt.settings', JSON.stringify({ deepestWord: false })));
    }
    let listRequests = 0;
    await page.route('**/word-lists/en-v1.txt', route => {
      listRequests++;
      return route.abort();
    });
    await open(page, '/zen/');
    await page.getByRole('button', { name: 'Write to this' }).click();
    await expect(page.locator('.daily-goal')).toBeVisible();
    for (let i = 0; i < 100; i++) await page.keyboard.insertText('chrysalis ');
    await expect(page.getByRole('status').filter({ hasText: "100 words on today's prompt." })).toBeVisible();
    if (listUnavailable) await expect.poll(() => listRequests).toBe(1);
    else expect(listRequests).toBe(0);
    await expect(page.getByRole('button', { name: /Deepest word today/ })).toHaveCount(0);
  });
}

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
  await page.getByRole('button', { name: 'Start blank' }).click();
  await offer.getByRole('button', { name: 'Not today' }).click();
  await expect(offer).toHaveCount(0);
  await expect(page.getByLabel('Free-flow typing input')).toBeFocused();
  const reopen = page.getByRole('button', { name: "Today's prompt" });
  await expect(reopen).toBeVisible();

  await page.reload();
  await expect(page.locator('html[data-app-ready="1"]')).toHaveCount(1, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Start blank' }).click();
  await expect(reopen).toBeVisible();
  await expect(offer).toHaveCount(0);
  await reopen.click();
  await expect(offer).toBeVisible();
});

test('keeps the prompt draft reachable after starting blank and offers a new prompt at midnight', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-10T12:00:00') });
  await open(page, '/zen/');
  await page.getByRole('button', { name: 'Write to this' }).click();
  await expect(page.locator('.daily-goal')).toContainText('0 of 100 words');
  await page.keyboard.insertText('one ');
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('one ');
  await page.reload();
  await page.getByRole('button', { name: 'Start blank' }).click();
  const resume = page.getByRole('button', { name: "Continue today's prompt" });
  await resume.click();
  await expect(page.locator('.daily-goal')).toContainText('1 of 100 words');

  await page.clock.setSystemTime(new Date('2026-12-10T23:59:59'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.clock.fastForward(2_000);
  await page.keyboard.insertText('more');
  await page.getByRole('button', { name: 'Set this prompt aside' }).click();
  await expect.poll(async () => (await draftBodies(page))[0]?.body).toBe('one \n\nmore');
  await expect(page.getByRole('group', { name: "Today's prompt" })).toContainText('A kitchen you knew as a child.');
});

test('reveals the deepest word in the open prompt with local storage blocked', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Denied', 'SecurityError'); } });
  });
  await open(page, '/zen/');
  await page.getByRole('button', { name: 'Write to this' }).click();
  const goal = page.getByRole('progressbar', { name: 'Prompt word goal' });
  await expect(goal).toHaveAttribute('aria-valuenow', '0');
  for (let i = 0; i < 100; i++) await page.keyboard.insertText('chrysalis ');
  await expect(goal).toHaveAttribute('aria-valuenow', '100');
  await expect(page.getByRole('button', { name: 'Deepest word today: chrysalis' })).toBeVisible();
});
