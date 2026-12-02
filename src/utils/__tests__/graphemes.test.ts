import { describe, expect, it } from 'vitest';
import { dropLastGrapheme } from '../graphemes';

describe('dropLastGrapheme', () => {
  it('removes one plain character', () => {
    expect(dropLastGrapheme('hi ')).toBe('hi');
    expect(dropLastGrapheme('a')).toBe('');
    expect(dropLastGrapheme('')).toBe('');
  });

  it('removes a whole emoji, not half of it', () => {
    expect(dropLastGrapheme('hi🙂')).toBe('hi');
    expect(dropLastGrapheme('hi🙂 ')).toBe('hi🙂');
  });

  it('removes a joined emoji and a combining accent as one', () => {
    expect(dropLastGrapheme('ok 👩‍👩‍👧')).toBe('ok ');
    expect(dropLastGrapheme('café')).toBe('caf');
  });
});
