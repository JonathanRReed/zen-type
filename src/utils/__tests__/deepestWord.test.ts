import { describe, expect, it } from 'vitest';
import { selectDeepestWord } from '../deepestWord';

const ranks = new Map(Object.entries({ cat: 10, look: 15, snow: 120, candle: 300, tempest: 300, chrysalis: 550 }));

describe('deepest word', () => {
  it('ignores typos and words from the prompt', () => {
    expect(selectDeepestWord('ChrYSALIS, chrsssaliss. Snow! candle42.', 'A CHRYSALIS?', ranks))
      .toEqual({ word: 'snow', rank: 120 });
  });

  it('uses the first occurrence when the highest ranks tie', () => {
    expect(selectDeepestWord('Look, TEMPEST. Candle. Tempest.', '', ranks))
      .toEqual({ word: 'tempest', rank: 300 });
  });

  it('ignores drafts with no eligible word and can rank a single word', () => {
    expect(selectDeepestWord('', 'Look up.', ranks)).toBeUndefined();
    expect(selectDeepestWord('cat', '', ranks)).toBeUndefined();
    expect(selectDeepestWord('look', '', ranks)).toEqual({ word: 'look', rank: 15 });
  });
});
