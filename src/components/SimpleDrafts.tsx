import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModal } from '../hooks/useModal';
import { IconClose } from './icons';

interface SimpleDraftsProps {
  isOpen: boolean;
  onClose: () => void;
}

const CHUNK_TIMEOUT_MS = 8000;

const DraftsLoading: React.FC<{ failed: boolean; onRetry: () => void; onClose: () => void }> = ({ failed, onRetry, onClose }) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModal(backdropRef, onClose);
  useEffect(() => closeRef.current?.focus(), []);
  return (
    <div ref={backdropRef} className="overlay-backdrop" role="dialog" aria-modal="true" aria-labelledby="drafts-loading-title">
      <div className="overlay-dismiss" aria-hidden="true" onClick={onClose} />
      <div className="overlay-card sheet">
        <div className="sheet-head">
          <h2 id="drafts-loading-title" className="sheet-title">Notes and drafts</h2>
          <button ref={closeRef} type="button" className="sheet-close" onClick={onClose} aria-label="Close notes and drafts">
            <IconClose />
          </button>
        </div>
        <p className="sheet-meta" role={failed ? 'alert' : 'status'}>{failed ? 'Could not open Notes and drafts.' : 'Opening your drafts…'}</p>
        {failed && (
          <div className="sheet-actions">
            <button type="button" className="btn btn-outline" onClick={onRetry}>Retry opening drafts</button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>Reload page</button>
          </div>
        )}
      </div>
    </div>
  );
};

const SimpleDrafts: React.FC<SimpleDraftsProps> = ({ isOpen, onClose }) => {
  const [attempt, setAttempt] = useState(0);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const [Manager, setManager] = useState<React.ComponentType<SimpleDraftsProps> | null>(null);

  // Keep Dexie and the editor off the first page load. Once loaded, keep the
  // manager mounted so an undo or save can finish after the overlay closes.
  useEffect(() => {
    if (!isOpen || Manager || attempt === failedAttempt) return;
    let active = true;
    const fail = () => { if (active) setFailedAttempt(attempt); };
    const timer = window.setTimeout(fail, CHUNK_TIMEOUT_MS);
    void import('./draft/DraftManager').then(module => {
      if (active) setManager(() => module.default);
    }, fail).finally(() => window.clearTimeout(timer));
    return () => { active = false; window.clearTimeout(timer); };
  }, [isOpen, Manager, attempt, failedAttempt]);

  if ((!isOpen && !Manager) || typeof document === 'undefined') return null;
  return createPortal(
    Manager
      ? <Manager isOpen={isOpen} onClose={onClose} />
      : <DraftsLoading failed={attempt === failedAttempt} onRetry={() => setAttempt(n => n + 1)} onClose={onClose} />,
    document.body,
  );
};

export default SimpleDrafts;
