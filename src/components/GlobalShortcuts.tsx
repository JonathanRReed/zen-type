import { useEffect, type FC } from 'react';
import { getSettings, updateSettings } from '../utils/storage';
import { armAudio } from '../utils/audio';
import { markInteractiveReady } from '../utils/interactiveReady';
import { registerKeycaps } from '../utils/keycaps';

// The Ctrl/Cmd shortcuts documented in the help sheet: Notes & Drafts, mute,
// and the progress view. A tiny client:only island so they fire even while a
// typing surface holds focus. Ctrl combos never produce characters, so there
// is no conflict with typing. Also the one place that arms the audio engine,
// and that makes the on-screen keycaps move with the real keys.
const GlobalShortcuts: FC = () => {
  useEffect(() => registerKeycaps(), []);

  useEffect(() => {
    armAudio();
    const onKeyDown = (e: KeyboardEvent) => {
      if ((!e.ctrlKey && !e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== 'd' && key !== 'm' && key !== 'p') return;
      // Claim the combo (notably Ctrl/Cmd+D bookmark) for the app action.
      e.preventDefault();
      e.stopPropagation();

      if (key === 'd') {
        window.dispatchEvent(new CustomEvent('toggleArchive'));
        return;
      }
      if (key === 'p') {
        window.dispatchEvent(new CustomEvent('toggleProgress'));
        return;
      }
      updateSettings({ soundEnabled: !getSettings().soundEnabled });
    };
    window.addEventListener('keydown', onKeyDown, true);
    const releaseReady = markInteractiveReady('shortcuts');
    return () => {
      releaseReady();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);
  return null;
};

export default GlobalShortcuts;
