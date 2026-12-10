import { useEffect, useRef, useState } from 'react';
import { formatDailyShare, type DailyRun } from '../utils/daily';

const SPEED_PREFERENCE = 'zt.daily.includeSpeed';
const RHYTHM_LABELS: Record<string, string> = { '▁': 'slower', '▄': 'typical', '█': 'faster', '·': 'no timing' };

function readSpeedPreference(): boolean {
  try { return localStorage.getItem(SPEED_PREFERENCE) === 'true'; } catch { return false; }
}

export default function DailyShare({ date, run }: { date: string; run: DailyRun }) {
  const [includeSpeed, setIncludeSpeed] = useState(readSpeedPreference);
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'select'>('ready');
  const [canShare] = useState(() => typeof navigator.share === 'function' &&
    window.matchMedia('(pointer: coarse)').matches);
  const field = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const copying = useRef(false);
  const text = formatDailyShare(date, run, includeSpeed);
  const [heading, firstRow, secondRow, ...tail] = text.split('\n');
  const [link, fragment] = tail.pop()!.split('#');
  const rows = [firstRow!, secondRow!];
  const rhythmLabel = rows.map(row => row.split(' ').map(symbol => RHYTHM_LABELS[symbol]).join(', ')).join('. ');

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (status === 'select') {
      field.current?.focus();
      field.current?.select();
    }
  }, [status]);

  const changeSpeed = (checked: boolean) => {
    setIncludeSpeed(checked);
    if (status === 'copied' || status === 'select') {
      window.clearTimeout(timer.current);
      setStatus('ready');
    }
    try { localStorage.setItem(SPEED_PREFERENCE, String(checked)); } catch { /* Keep the choice for this view. */ }
  };

  const copy = async () => {
    if (copying.current) return;
    copying.current = true;
    window.clearTimeout(timer.current);
    setStatus('copying');
    try {
      await Promise.race([
        navigator.clipboard.writeText(text),
        new Promise((_, reject) => { timer.current = window.setTimeout(reject, 1500); }),
      ]);
      window.clearTimeout(timer.current);
      setStatus('copied');
      timer.current = window.setTimeout(() => setStatus('ready'), 1600);
    } catch {
      window.clearTimeout(timer.current);
      setStatus('select');
    } finally {
      copying.current = false;
    }
  };

  const share = async () => {
    try {
      await navigator.share({ text });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setStatus('select');
        field.current?.focus();
        field.current?.select();
      }
    }
  };

  return (
    <div className="daily-share">
      <figure className="daily-share-preview" aria-label="Share preview">
        <p>{heading}</p>
        <div className="daily-share-grid" role="img" aria-label={`Typing rhythm. ${rhythmLabel}.`}>
          {rows.map((row, index) => <span key={index} aria-hidden="true">{row}</span>)}
        </div>
        {tail.map(line => <p key={line}>{line}</p>)}
        <p className="daily-share-url">{link}<wbr /><span>#{fragment}</span></p>
        <figcaption className="daily-share-legend">
          {Object.entries(RHYTHM_LABELS).slice(0, 3).map(([symbol, label]) => (
            <span key={symbol}><span className="daily-share-symbol" aria-hidden="true">{symbol}</span> {label}</span>
          ))}
        </figcaption>
      </figure>
      <div className="daily-actions">
        <button type="button" className="daily-action daily-copy" onClick={() => void copy()}>
          {status === 'copied' ? 'Copied' : status === 'copying' ? 'Copying…' : 'Copy result'}
        </button>
        {canShare && <button type="button" className="daily-action" onClick={() => void share()}>Share</button>}
        <label className="daily-speed">
          <input type="checkbox" checked={includeSpeed} disabled={status === 'copying'}
            onChange={event => changeSpeed(event.currentTarget.checked)} />
          Include speed
        </label>
      </div>
      <span role="status" className="sr-only">
        {status === 'copied' ? 'Result copied.' : status === 'select' ? 'Copy the selected text.' : ''}
      </span>
      {status === 'select' && (
        <textarea ref={field} className="daily-share-text" value={text} rows={tail.length + 4} readOnly aria-label="Result text" />
      )}
    </div>
  );
}
