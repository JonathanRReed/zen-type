import { describe, expect, it } from 'vitest';
import { takeBackCommit } from '../zenTranscript';

describe('takeBackCommit', () => {
  const earlier = 'The amber lantern.\n\n';

  it.each([' ', ',', '.', '\n', ''])('removes the exact word and %j delimiter', (delimiter) => {
    const word = 'あかり 👩🏽‍🚀';
    expect(takeBackCommit(earlier + word + delimiter, {
      start: earlier.length, word, delimiter, prefix: '',
    })).toBe(earlier);
  });

  it('removes the paragraph separator inserted on the first commit after continuing', () => {
    expect(takeBackCommit('Earlier.\n\nlantern ', {
      start: 8, word: 'lantern', delimiter: ' ', prefix: '\n\n',
    })).toBe('Earlier.');
  });

  it('leaves identical earlier words and refuses to remove a stale commit', () => {
    const commit = { start: 8, word: 'lantern', delimiter: ' ', prefix: '' };
    expect(takeBackCommit('lantern lantern ', commit)).toBe('lantern ');
    expect(takeBackCommit('lantern lantern glows ', commit)).toBeNull();
    expect(takeBackCommit('lantern lantern.', commit)).toBeNull();
  });
});
