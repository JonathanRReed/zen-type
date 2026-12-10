export interface DeepestWord {
  word: string;
  rank: number;
}

const wordsIn = (text: string): string[] =>
  text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}_]+(?:['’][\p{L}\p{M}\p{N}_]+)*/gu) ?? [];

export function selectDeepestWord(
  draft: string,
  prompt: string,
  ranks: ReadonlyMap<string, number>,
): DeepestWord | undefined {
  const promptWords = new Set(wordsIn(prompt));
  let deepest: DeepestWord | undefined;
  for (const word of wordsIn(draft)) {
    if (word.length < 4 || promptWords.has(word)) continue;
    const rank = ranks.get(word);
    if (rank !== undefined && (!deepest || rank > deepest.rank)) deepest = { word, rank };
  }
  return deepest;
}

export async function findDeepestWord(draft: string, prompt: string, signal: AbortSignal): Promise<DeepestWord | undefined> {
  // Robyn Speer's wordfreq 3.1.1 English data, CC BY-SA 4.0. See the notice next to the list.
  const response = await fetch(`${import.meta.env.BASE_URL}word-lists/en-v1.txt`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  });
  if (!response.ok) return;
  const text = await response.text();
  const ranks = new Map(text.trimEnd().split('\n').map((word, index) => [word, index + 1]));
  return selectDeepestWord(draft, prompt, ranks);
}
