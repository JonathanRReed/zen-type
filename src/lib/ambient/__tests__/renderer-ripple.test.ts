import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmbientRenderer } from '../renderer';
import { installWebGLHarness } from './webglTestUtils';

let renderer: AmbientRenderer | null = null;
afterEach(() => { renderer?.dispose(); renderer = null; vi.restoreAllMocks(); });

function setup(motion: boolean) {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const harness = installWebGLHarness();
  const canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'clientWidth', { value: 1000, configurable: true });
  Object.defineProperty(canvas, 'clientHeight', { value: 600, configurable: true });
  renderer = new AmbientRenderer(canvas);
  renderer.setOptions({ motion, fps: 60, scale: 0.5 });
  renderer.resize();
  renderer.start();
  const frame = (ms: number) => { now += ms; harness.runFrame(now); };
  return { harness, instance: renderer, frame };
}

const live = (ripples: number[] | undefined) => (ripples ?? []).filter(s => s > 0).length;

describe('AmbientRenderer ripples', () => {
  it('draws a ripple from the next frame and lets it go once it has faded', () => {
    const { harness, instance, frame } = setup(true);
    for (let i = 0; i < 4; i++) frame(1000 / 60);
    expect(live(harness.draws.at(-1)?.ripples)).toBe(0);
    instance.ripple(0.5, 0.5);
    for (let i = 0; i < 2; i++) frame(1000 / 60);
    expect(live(harness.draws.at(-1)?.ripples)).toBe(1);
    for (let i = 0; i < 160; i++) frame(1000 / 60);
    expect(live(harness.draws.at(-1)?.ripples)).toBe(0);
  });

  it('keeps four at most, dropping the oldest', () => {
    const { harness, instance, frame } = setup(true);
    frame(1000 / 60);
    for (let i = 0; i < 6; i++) instance.ripple(0.1 * i, 0.5, i + 1);
    for (let i = 0; i < 2; i++) frame(1000 / 60);
    expect(harness.draws.at(-1)?.ripples).toEqual([3, 4, 5, 6]);
  });

  it('clears live ripples and typing energy when motion is disabled', () => {
    const { harness, instance, frame } = setup(true);
    instance.ripple(0.5, 0.5);
    instance.bumpEnergy();
    frame(30);
    expect(harness.draws.at(-1)?.energy).toBeGreaterThan(0);
    instance.setOptions({ motion: false });
    instance.bumpEnergy();
    instance.setOptions({ motion: true });
    frame(30);
    expect(harness.draws.at(-1)).toMatchObject({ energy: 0, ripples: [0, 0, 0, 0] });
  });

  it('ignores ripples while the scene is still', () => {
    const { harness, instance, frame } = setup(false);
    instance.ripple(0.5, 0.5);
    instance.setOptions({ motion: false, fps: 60, scale: 0.6 });
    frame(1000 / 60);
    expect(harness.draws.length).toBeGreaterThan(0);
    expect(harness.draws.every(d => live(d.ripples) === 0)).toBe(true);
  });
});
