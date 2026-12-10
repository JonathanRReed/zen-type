import { expect, test, vi } from 'vitest';
import { readKept } from '../kept';

test('reads kept passages in storage order with optional metadata', () => {
  const entries = [
    { text: 'Water flows.', author: 'Lao Tzu', source: 'Tao Te Ching', keptAt: '2026-12-10T10:00:00Z' },
    { text: 'The first line.\nThe second line.', keptAt: 1_799_456_400_000 },
    { text: 'My own text.' },
  ];
  localStorage.setItem('zt.kept', JSON.stringify(entries));
  expect(readKept()).toEqual(entries);
});

test('resolves the IDs saved by Quote Mode without inventing a save date', () => {
  const quotes = [{ id: 'lao-tzu-08', text: 'Let it be still.', author: 'Lao Tzu' }];
  localStorage.setItem('zt.kept', JSON.stringify(['lao-tzu-08', 'missing', 'lao-tzu-08']));
  expect(readKept(quotes)).toEqual([{ text: 'Let it be still.', author: 'Lao Tzu' }]);
  localStorage.setItem('zt.kept', JSON.stringify(['lao-tzu-08', { text: 'Mixed format.' }]));
  expect(readKept(quotes)).toEqual([]);
});

test.each([
  '{oops', '{}', 'null', '[null]', '[["text"]]', '[{"text":" "}]', '[{"author":"Lao Tzu"}]',
  '[{"text":"Valid"},{"text":12}]', '[{"text":"Passage","author":12}]',
  '[{"text":"Passage","source":null}]', '[{"text":"Passage","keptAt":"invalid"}]',
])('returns an empty shelf for malformed input %s', raw => {
  localStorage.setItem('zt.kept', raw);
  expect(readKept()).toEqual([]);
});

test('returns an empty shelf when storage is missing or blocked', () => {
  expect(readKept()).toEqual([]);
  const getItem = vi.spyOn(localStorage, 'getItem').mockImplementation(() => { throw new DOMException('Blocked'); });
  try {
    expect(readKept()).toEqual([]);
  } finally {
    getItem.mockRestore();
  }
});
