import { useEffect, useRef, useState } from 'react';

export default function DailyShare({ text }: { text: string }) {
  const [status, setStatus] = useState<'ready' | 'copying' | 'copied' | 'select'>('ready');
  const [canShare] = useState(() => typeof navigator.share === 'function' &&
    window.matchMedia('(pointer: coarse)').matches);
  const field = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const copying = useRef(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (status === 'select') {
      field.current?.focus();
      field.current?.select();
    }
  }, [status]);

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
    <>
      <button type="button" className="daily-action daily-copy" onClick={() => void copy()}>
        {status === 'copied' ? 'Copied' : status === 'copying' ? 'Copying…' : 'Copy result'}
      </button>
      {canShare && <button type="button" className="daily-action" onClick={() => void share()}>Share</button>}
      <span role="status" className="sr-only">
        {status === 'copied' ? 'Result copied.' : status === 'select' ? 'Copy the selected text.' : ''}
      </span>
      {status === 'select' && (
        <textarea ref={field} className="daily-share-text" value={text} rows={4} readOnly aria-label="Result text" />
      )}
    </>
  );
}
