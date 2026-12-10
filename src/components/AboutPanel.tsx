import React from 'react';
import { IconBack } from './icons';

interface AboutPanelProps {
  onClose: () => void;
}

export const AboutPanel: React.FC<AboutPanelProps> = ({ onClose }) => (
  <>
    <div className="sheet-head">
      <h2 id="pause-about-title" className="sheet-title">About</h2>
      <button type="button" className="sheet-close" onClick={onClose} aria-label="Back to menu">
        <IconBack />
      </button>
    </div>
    <div className="sheet-prose overlay-about">
      <p>
        In Quote mode, type a passage and see your speed and accuracy. In Zen mode, words drift away as you write.
        You can find what you wrote in Notes and drafts.
      </p>
      <p>
        Your history, settings, and drafts stay in this browser.
      </p>
      <p>
        Made by <a href="https://jonathanrreed.com" target="_blank" rel="noopener noreferrer">Jonathan R. Reed</a>.
      </p>
      <nav aria-label="About Zen Typer">
        <a href="/about/">About Zen Typer</a>
        <a href="/whats-new/">Release notes</a>
        <a href="/contact/">Contact</a>
      </nav>
    </div>
  </>
);
