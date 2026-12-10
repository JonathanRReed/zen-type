import type { ReactNode } from 'react';
import { splitSource } from '../utils/quotes';

export default function PassageCredit({ author, source, concealed }: {
  author?: string;
  source?: string;
  concealed?: ReactNode;
}) {
  const credit = splitSource(source);
  if (concealed) return <p className="passage-credit daily-concealed">{concealed}</p>;
  if (!author && !credit.title) return null;
  return (
    <p className="passage-credit">
      {author && author !== 'Proverb' && <span className="credit-author">{author}</span>}
      {credit.title && <cite>{credit.title}</cite>}
      {credit.detail && <span className="credit-detail">{credit.detail}</span>}
    </p>
  );
}
