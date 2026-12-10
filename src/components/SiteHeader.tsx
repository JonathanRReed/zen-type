import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import ThemeToggle from './ThemeToggle';
import { Mark, IconShuffle, IconPen, IconPage, IconSoundOn, IconSoundOff, IconMenu } from './icons';
import { getSettings, updateSettings, syncTypingFont } from '../utils/storage';
import { useSettings } from '../hooks/useSettings';
import { feelAt } from '../utils/feel';
import { motionAllowed } from '../utils/motion';

// The mark's four keys take one lap around the caret and land back home.
// Offsets are in the mark's own units, in the order the bars are drawn.
const LAPS: ReadonlyArray<ReadonlyArray<[number, number]>> = [
  [[19, 0], [19, 11], [0, 11]],
  [[0, 11], [-19, 11], [-19, 0]],
  [[0, -11], [19, -11], [19, 0]],
  [[-19, 0], [-19, -11], [0, -11]],
];

const shuffleMark = (wordmark: HTMLElement) => {
  feelAt('poke', wordmark);
  if (!motionAllowed()) return;
  wordmark.querySelectorAll<SVGRectElement>('.mark-bar').forEach((bar, i) => {
    const stops: Array<[number, number]> = [[0, 0], ...(LAPS[i] ?? []), [0, 0]];
    bar.animate?.(
      stops.map(([x, y]) => ({ transform: `translate(${x}px, ${y}px)` })),
      { duration: 520, easing: 'cubic-bezier(0.45, 0, 0.25, 1)' },
    );
  });
};

// Clicking home while already home would reload into the same picture, so the
// mark answers instead. Every other page, and every modified click, navigates.
const onWordmarkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (window.location.pathname !== '/') return;
  e.preventDefault();
  shuffleMark(e.currentTarget);
};

const newQuote = (e: React.MouseEvent<HTMLButtonElement>) => {
  window.dispatchEvent(new CustomEvent('newQuote'));
  if (!motionAllowed()) return;
  // One turn about the middle: the two arrows trade places and come back.
  e.currentTarget.querySelector('svg')?.animate?.(
    [{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(360deg)' }],
    { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  );
};

/**
 * One underline under the modes. It rests on the current page and slides to
 * whichever tab the pointer or keyboard is on, showing where a click will go.
 */
function useModeLine() {
  const navRef = useRef<HTMLElement>(null);
  const lineRef = useRef<HTMLElement>(null);

  const moveLine = useCallback((to?: HTMLElement) => {
    const line = lineRef.current;
    const link = to ?? navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!line || !link) return;
    const inset = Number.parseFloat(getComputedStyle(link).paddingLeft) || 0;
    // The line is 1px wide, so its scale is its width.
    line.style.transform = `translateX(${link.offsetLeft + inset}px) scaleX(${link.offsetWidth - inset * 2})`;
    line.toggleAttribute('data-preview', link.getAttribute('aria-current') !== 'page');
  }, []);

  useLayoutEffect(() => {
    moveLine();
    // The web font and the breakpoints both change the tabs' widths.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => moveLine());
    if (navRef.current) observer?.observe(navRef.current);
    // Placed first, animated after: the line must not slide in on page load.
    const frame = requestAnimationFrame(() => lineRef.current?.setAttribute('data-live', ''));
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [moveLine]);

  const preview = {
    onPointerEnter: (e: React.PointerEvent<HTMLAnchorElement>) => {
      if (e.pointerType === 'mouse') moveLine(e.currentTarget);
    },
    onPointerLeave: () => moveLine(),
    onFocus: (e: React.FocusEvent<HTMLAnchorElement>) => moveLine(e.currentTarget),
    onBlur: () => moveLine(),
  };

  return { navRef, lineRef, preview };
}

interface SiteHeaderProps {
  mode: 'zen' | 'quote' | 'daily';
}

const SiteHeader: React.FC<SiteHeaderProps> = ({ mode }) => {
  const settings = useSettings();
  const soundOn = !!settings.soundEnabled;
  const { navRef, lineRef, preview } = useModeLine();

  // The speaker draws its waves (or its strike) only when the sound actually
  // changes, by this button or Ctrl+M, and never when the page arrives.
  const [shownSound, setShownSound] = useState(soundOn);
  const [soundChanged, setSoundChanged] = useState(false);
  if (shownSound !== soundOn) {
    setShownSound(soundOn);
    setSoundChanged(true);
  }

  useEffect(() => {
    // Stored font and caret choices must apply on first paint, not only after
    // a setting is touched.
    const initial = getSettings();
    if (initial.fontFamily) syncTypingFont(initial.fontFamily);
    if (initial.caretStyle) document.documentElement.setAttribute('data-caret', initial.caretStyle);
  }, []);

  const toggleSound = () => {
    const current = getSettings();
    const next = !current.soundEnabled;
    updateSettings({
      soundEnabled: next,
      switchSound: next && current.switchSound === 'none' ? 'thock' : (current.switchSound ?? 'thock'),
    });
  };

  return (
    <header className="masthead">
      <div className="masthead-start">
        <a className="wordmark" href="/" aria-label="Zen Typer home" onClick={onWordmarkClick}>
          <Mark />
          <span>Zen Typer</span>
        </a>
        <nav ref={navRef} aria-label="Mode" className="modes">
          <a href="/quote/" aria-current={mode === 'quote' ? 'page' : undefined} {...preview}>Quote</a>
          <a href="/zen/" aria-current={mode === 'zen' ? 'page' : undefined} {...preview}>Zen</a>
          <a href="/daily/" aria-current={mode === 'daily' ? 'page' : undefined} {...preview}>Daily</a>
          <i ref={lineRef} className="modes-line" aria-hidden="true" />
        </nav>
      </div>

      <div className="masthead-end">
        {mode === 'quote' && (
          <>
            <button
              id="header-new-quote"
              type="button"
              className="act"
              onClick={newQuote}
            >
              <IconShuffle />
              <span>New quote</span>
            </button>
            <button
              id="header-custom-quote"
              type="button"
              className="act act-roomy"
              onClick={() => window.dispatchEvent(new CustomEvent('openCustomText'))}
            >
              <IconPen />
              <span>Custom text</span>
            </button>
          </>
        )}
        {mode === 'zen' && (
          <button
            type="button"
            className="act"
            onClick={() => window.dispatchEvent(new CustomEvent('toggleArchive', { detail: true }))}
          >
            <IconPage />
            <span>Drafts</span>
          </button>
        )}
        <i className="masthead-rule" aria-hidden="true" />
        <button
          type="button"
          className="act act-icon act-sound"
          data-changed={soundChanged || undefined}
          aria-pressed={soundOn}
          aria-label={soundOn ? 'Mute sound effects' : 'Enable sound effects'}
          title={soundOn ? 'Sound on (Ctrl+M)' : 'Sound off (Ctrl+M)'}
          onClick={toggleSound}
        >
          {soundOn ? <IconSoundOn /> : <IconSoundOff />}
        </button>
        <ThemeToggle />
        <button
          type="button"
          className="act act-icon act-menu"
          aria-label="Open menu"
          title="Menu (Esc)"
          onClick={() => window.dispatchEvent(new CustomEvent('togglePause', { detail: true }))}
        >
          <IconMenu />
        </button>
      </div>
    </header>
  );
};

export default SiteHeader;
