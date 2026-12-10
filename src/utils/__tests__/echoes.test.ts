import { describe, expect, it } from 'vitest';
import { EchoCooldown, matchEcho } from '../../data/echoes';

describe('Zen scene echoes', () => {
  it('matches whole committed words across case, punctuation and a plain plural', () => {
    expect(matchEcho('“SNOW!”')).toEqual({ word: 'snow', kind: 'frost' });
    expect(matchEcho('Moons,')).toEqual({ word: 'moon', kind: 'moon' });
    expect(matchEcho('moonlight')).toBeNull();
    expect(matchEcho('snow shower')).toBeNull();
    expect(matchEcho('snow2')).toBeNull();
  });

  it('allows one echo every four seconds and waits thirty seconds per word', () => {
    const cooldown = new EchoCooldown();
    expect(cooldown.take('Moon', 0)?.word).toBe('moon');
    expect(cooldown.take('rain', 3_999)).toBeNull();
    expect(cooldown.take('rain', 4_000)?.word).toBe('rain');
    expect(cooldown.take('moons.', 29_999)).toBeNull();
    expect(cooldown.take('moons.', 30_000)?.word).toBe('moon');
  });
});
