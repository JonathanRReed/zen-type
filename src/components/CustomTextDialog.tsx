import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModal } from '../hooks/useModal';
import { CUSTOM_TEXT_MAX, normalizeCustomText } from '../utils/quotes';

const TEXT_KEY = 'zt.customText.pending';
let pendingText = '';

function readPendingText(): string {
  try { return sessionStorage.getItem(TEXT_KEY) ?? pendingText; }
  catch { return pendingText; }
}

function rememberText(value: string) {
  pendingText = value;
  try {
    if (value) sessionStorage.setItem(TEXT_KEY, value);
    else sessionStorage.removeItem(TEXT_KEY);
  } catch { /* Keep the text for this page. */ }
}

interface CustomTextDialogProps {
  onSubmit: (text: string) => void;
  onClose: () => void;
}

// Paste or write a passage to practice on. It replaces the browser prompt()
// the header used to open, which could not show a length limit, wrapped
// nothing, and looked like an error.
const CustomTextDialog: React.FC<CustomTextDialogProps> = ({ onSubmit, onClose }) => {
  const [value, setValue] = useState(readPendingText);
  const [trimmedPaste, setTrimmedPaste] = useState(false);
  const backdropRef = useRef<HTMLDivElement>(null);
  useModal(backdropRef, onClose);

  const text = normalizeCustomText(value);
  const words = text ? text.split(' ').length : 0;

  const submit = () => {
    if (!text) return;
    rememberText('');
    onSubmit(text);
  };

  // The quote stage is its own stacking layer, so a sheet rendered inside it
  // sat under the header and the stats line. It goes on the body instead.
  return createPortal(
    <div
      ref={backdropRef}
      className="overlay-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-text-title"
    >
      <div className="overlay-dismiss" aria-hidden="true" onClick={onClose} />
      <form
        className="overlay-card sheet sheet-md custom-text-sheet"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
      >
        <h2 id="custom-text-title" className="sheet-title">Type your own text</h2>
        <p className="sheet-lede">
          Paste or write up to {CUSTOM_TEXT_MAX.toLocaleString()} characters. Line breaks become spaces.
        </p>
        <textarea
          // The dialog exists to be typed into; focus belongs here on open.
          // eslint-disable-next-line jsx-a11y-x/no-autofocus
          autoFocus
          className="field field-area"
          aria-label="Text to practice"
          placeholder="A paragraph you are learning, a speech, the opening of a book"
          rows={6}
          value={value}
          spellCheck={false}
          aria-describedby="custom-text-count"
          onChange={(e) => {
            const raw = e.target.value;
            // Among the punctuation substitutions, only the ellipsis changes length.
            const overflow = raw.replace(/…/g, '...').replace(/\s+/g, ' ').trim().length > CUSTOM_TEXT_MAX;
            const next = overflow ? normalizeCustomText(raw) : raw;
            setTrimmedPaste(overflow);
            setValue(next);
            rememberText(next);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="sheet-foot">
          <p id="custom-text-count" className="sheet-meta" role="status">
            {trimmedPaste
              ? `Trimmed to fit the ${CUSTOM_TEXT_MAX.toLocaleString()} character limit.`
              : text
                ? `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}, ${text.length.toLocaleString()} / ${CUSTOM_TEXT_MAX.toLocaleString()} characters`
                : 'Enter text to start.'}
          </p>
          <div className="sheet-actions">
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!text}>Start typing</button>
          </div>
        </div>
      </form>
    </div>,
    document.body,
  );
};

export default CustomTextDialog;
