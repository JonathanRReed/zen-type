import { useId, useState } from 'react';
import type { DeepestWord } from '../utils/deepestWord';

const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' });
const suffixes = { one: 'st', two: 'nd', few: 'rd' } as const;

export default function DeepestWordNote({ word, rank, today }: DeepestWord & { today?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const rankId = useId();
  const ordinal = ordinalRules.select(rank);
  const suffix = ordinal in suffixes ? suffixes[ordinal as keyof typeof suffixes] : 'th';
  return (
    <div className="deepest-word-note">
      <button type="button" aria-expanded={expanded} aria-controls={rankId} onClick={() => setExpanded(value => !value)}>
        {today ? 'Deepest word today: ' : 'Deepest word: '}<em>{word}</em>
      </button>
      <p id={rankId} hidden={!expanded}>About {rank.toLocaleString('en')}{suffix} most common in English.</p>
    </div>
  );
}
