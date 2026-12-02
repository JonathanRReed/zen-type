// Deleting "one character" from text a person typed means one grapheme: an
// emoji or an accented letter can be several UTF-16 units, and cutting one
// unit off the end leaves half of it behind.

type SegmenterLike = { segment(input: string): Iterable<{ index: number }> };

const segmenter: SegmenterLike | null = (() => {
  const Ctor = (Intl as unknown as { Segmenter?: new (locale?: string, options?: { granularity: 'grapheme' }) => SegmenterLike }).Segmenter;
  return Ctor ? new Ctor(undefined, { granularity: 'grapheme' }) : null;
})();

/** The text without its last grapheme. */
export function dropLastGrapheme(text: string): string {
  if (!text) return text;
  if (segmenter) {
    let start = 0;
    for (const part of segmenter.segment(text)) start = part.index;
    return text.slice(0, start);
  }
  // No Intl.Segmenter: at least keep surrogate pairs whole.
  return Array.from(text).slice(0, -1).join('');
}
