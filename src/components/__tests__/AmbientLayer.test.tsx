import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AmbientLayer from '../AmbientLayer';
import { installWebGLHarness } from '../../lib/ambient/__tests__/webglTestUtils';

const preferences = vi.hoisted(() => ({ theme: 'Ocean', reducedMotion: false, performanceMode: false }));
vi.mock('../../hooks/useSettings', () => ({ useSettings: () => preferences }));
vi.mock('../../hooks/useMotionPreference', () => ({ useMotionPreference: () => preferences }));

const originals = {
  width: Object.getOwnPropertyDescriptor(window, 'innerWidth')!,
  height: Object.getOwnPropertyDescriptor(window, 'innerHeight')!,
  dpr: Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')!,
  hidden: Object.getOwnPropertyDescriptor(document, 'hidden'),
};
let root: Root | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(preferences, { theme: 'Ocean', reducedMotion: false, performanceMode: false });
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
  Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
  Object.defineProperty(document, 'hidden', { value: false, configurable: true });
});

afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Object.defineProperty(window, 'innerWidth', originals.width);
  Object.defineProperty(window, 'innerHeight', originals.height);
  Object.defineProperty(window, 'devicePixelRatio', originals.dpr);
  if (originals.hidden) Object.defineProperty(document, 'hidden', originals.hidden);
  else Reflect.deleteProperty(document, 'hidden');
  delete document.documentElement.dataset.paused;
  delete document.documentElement.dataset.below;
  document.body.style.overflow = '';
  document.body.innerHTML = '';
});

async function mountAmbient() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(AmbientLayer)));
  return container;
}

describe('AmbientLayer startup', () => {
  for (const preference of ['normal', 'reducedMotion', 'performanceMode'] as const) {
    it(`paints one configured first frame with ${preference}`, async () => {
      if (preference !== 'normal') preferences[preference] = true;
      const harness = installWebGLHarness();
      const container = await mountAmbient();
      expect(harness.draws).toHaveLength(1);
      expect(harness.draws[0]).toMatchObject({ width: 351, height: 760, theme: 3, base: [0.024, 0.086, 0.141] });
      expect(container.querySelector('canvas')?.classList.contains('is-ready')).toBe(true);
      expect(harness.requestFrame).toHaveBeenCalledTimes(preference === 'normal' ? 1 : 0);
      if (preference !== 'normal') expect(harness.draws[0]?.time).toBe(37);
      await act(async () => vi.advanceTimersByTime(120));
      expect(harness.draws).toHaveLength(1);
    });
  }

  for (const preference of ['reducedMotion', 'performanceMode'] as const) {
    it(`freezes and resumes after post-mount ${preference} changes`, async () => {
      const harness = installWebGLHarness();
      await mountAmbient();
      harness.draws.length = 0;
      preferences[preference] = true;
      await act(async () => root?.render(createElement(AmbientLayer)));
      expect(harness.draws).toHaveLength(1);
      expect(harness.draws[0]?.time).toBe(37);
      expect(harness.frames.size).toBe(0);
      preferences[preference] = false;
      await act(async () => root?.render(createElement(AmbientLayer)));
      expect(harness.frames.size).toBe(1);
      await act(async () => harness.runFrame(1000));
      expect(harness.draws).toHaveLength(2);
      expect(harness.draws[1]?.time).not.toBe(37);
      expect(harness.frames.size).toBe(1);
  });
  }

  it('resumes only when the menu is closed and the typing stage is visible', async () => {
    const harness = installWebGLHarness();
    await mountAmbient();
    const html = document.documentElement;
    await act(async () => { html.dataset.paused = 'true'; });
    expect(harness.frames.size).toBe(0);
    await act(async () => {
      html.dataset.below = 'on';
      html.dataset.paused = 'false';
    });
    expect(harness.frames.size).toBe(0);
    await act(async () => {
      document.body.style.overflow = 'hidden';
      delete html.dataset.below;
    });
    expect(harness.frames.size).toBe(0);
    await act(async () => { document.body.style.overflow = ''; });
    expect(harness.frames.size).toBe(1);
  });

  describe('with a worker to start the graphics', () => {
    class FakeWorker {
      static last: FakeWorker;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      postMessage = vi.fn();
      terminate = vi.fn();
      constructor() { FakeWorker.last = this; }
    }
    const say = (data: string) => act(async () => FakeWorker.last.onmessage?.({ data }));
    const typing = (on: boolean) => act(async () => {
      if (on) document.documentElement.setAttribute('data-typing', 'on');
      else document.documentElement.removeAttribute('data-typing');
    });
    beforeEach(() => {
      vi.stubGlobal('Worker', FakeWorker);
      vi.stubGlobal('OffscreenCanvas', class {});
    });
    afterEach(() => document.documentElement.removeAttribute('data-typing'));

    it("opens the scene's own context only once the graphics are warm, then lets the worker go", async () => {
      const harness = installWebGLHarness();
      await mountAmbient();
      await say('loaded');
      expect(FakeWorker.last.postMessage).toHaveBeenCalledTimes(1);
      expect(HTMLCanvasElement.prototype.getContext).not.toHaveBeenCalled();
      expect(FakeWorker.last.terminate).not.toHaveBeenCalled();
      await say('warm');
      expect(harness.draws).toHaveLength(1);
      expect(FakeWorker.last.terminate).toHaveBeenCalled();
    });

    it('still opens the scene when the worker fails', async () => {
      const harness = installWebGLHarness();
      await mountAmbient();
      await act(async () => FakeWorker.last.onerror?.());
      expect(harness.draws).toHaveLength(1);
    });

    it('starts neither the graphics nor the scene during a typing burst', async () => {
      const harness = installWebGLHarness();
      await mountAmbient();
      await typing(true);
      await say('loaded');
      expect(FakeWorker.last.postMessage).not.toHaveBeenCalled();
      await typing(false);
      expect(FakeWorker.last.postMessage).toHaveBeenCalledTimes(1);
      await typing(true);
      await say('warm');
      expect(harness.draws).toHaveLength(0);
      await typing(false);
      expect(harness.draws).toHaveLength(1);
    });

    it('never opens a scene that was unmounted while the worker was busy', async () => {
      const harness = installWebGLHarness();
      await mountAmbient();
      await act(async () => root?.unmount());
      root = null;
      expect(FakeWorker.last.terminate).toHaveBeenCalled();
      await say('warm');
      expect(harness.draws).toHaveLength(0);
    });
  });

  it('keeps the aspect ratio on large displays and restores phone resolution on resize', async () => {
    const harness = installWebGLHarness();
    await mountAmbient();
    function resize(width: number, height: number) {
      Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
      window.dispatchEvent(new Event('resize'));
    }
    resize(2880, 1800);
    expect(harness.draws.at(-1)).toMatchObject({ width: 960, height: 600 });
    resize(390, 844);
    expect(harness.draws.at(-1)).toMatchObject({ width: 351, height: 760 });
  });

  it('repaints an actual theme change while reduced motion stays frozen', async () => {
    preferences.reducedMotion = true;
    const harness = installWebGLHarness();
    await mountAmbient();
    harness.draws.length = 0;
    preferences.theme = 'Forest';
    await act(async () => root?.render(createElement(AmbientLayer)));
    expect(harness.draws).toHaveLength(1);
    expect(harness.draws[0]).toMatchObject({ theme: 5, base: [0.024, 0.078, 0.063], time: 37 });
    await act(async () => vi.advanceTimersByTime(120));
    expect(harness.draws).toHaveLength(1);
    expect(harness.frames.size).toBe(0);
  });
});
