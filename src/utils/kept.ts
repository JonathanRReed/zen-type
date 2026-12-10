import type { Quote } from './quotes';

export interface KeptPassage {
  text: string;
  author?: string;
  source?: string;
  keptAt?: string | number;
}

function isKeptPassage(value: unknown): value is KeptPassage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { text, author, source, keptAt } = value as Partial<KeptPassage>;
  return typeof text === 'string' && text.trim().length > 0 &&
    (author === undefined || typeof author === 'string') &&
    (source === undefined || typeof source === 'string') &&
    (keptAt === undefined || (
      (typeof keptAt === 'string' || typeof keptAt === 'number') &&
      Number.isFinite(new Date(keptAt).getTime())
    ));
}

export function readKept(quotes: readonly Quote[] = []): KeptPassage[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('zt.kept') ?? '[]');
    if (!Array.isArray(value)) return [];
    if (value.every(isKeptPassage)) return value;
    // Quote Mode keeps catalog IDs. That format has no save date.
    if (!value.every((id): id is string => typeof id === 'string' && id.trim().length > 0)) return [];
    const byId = new Map(quotes.map(quote => [quote.id, quote]));
    return [...new Set(value)].flatMap(id => {
      const quote = byId.get(id);
      if (!quote) return [];
      const { text, author, source } = quote;
      return [{ text, author, ...(source === undefined ? {} : { source }) }];
    });
  } catch {
    return [];
  }
}
