const ECHO_WORDS = {
  moon: 'moon',
  crescent: 'moon',
  star: 'light',
  starlight: 'light',
  light: 'light',
  dawn: 'light',
  snow: 'frost',
  snowflake: 'frost',
  frost: 'frost',
  ice: 'frost',
  rain: 'water',
  wave: 'water',
  tide: 'water',
  ripple: 'water',
  leaf: 'growth',
  bloom: 'growth',
  petal: 'growth',
  blossom: 'growth',
  bird: 'air',
  wind: 'air',
  fire: 'heat',
  ember: 'heat',
  candle: 'heat',
  bell: 'sound',
  tea: 'heat',
} as const;

type EchoWord = keyof typeof ECHO_WORDS;

export interface SceneEcho {
  word: EchoWord;
  kind: (typeof ECHO_WORDS)[EchoWord];
}

function isEchoWord(word: string): word is EchoWord {
  return Object.hasOwn(ECHO_WORDS, word);
}

export function matchEcho(text: string): SceneEcho | null {
  const lower = text.trim().toLowerCase().replace(/^\p{P}+|\p{P}+$/gu, '');
  const word = lower.endsWith('s') ? lower.slice(0, -1) : lower;
  return isEchoWord(word) ? { word, kind: ECHO_WORDS[word] } : null;
}

export class EchoCooldown {
  private lastEcho = -Infinity;
  private lastByWord = new Map<EchoWord, number>();

  take(text: string, now: number): SceneEcho | null {
    if (now - this.lastEcho < 4_000) return null;
    const echo = matchEcho(text);
    if (!echo || now - (this.lastByWord.get(echo.word) ?? -Infinity) < 30_000) return null;
    this.lastEcho = now;
    this.lastByWord.set(echo.word, now);
    return echo;
  }
}
