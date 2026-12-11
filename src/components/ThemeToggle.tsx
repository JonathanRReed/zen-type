import React, { useState, useEffect, useRef } from 'react';
import { getSettings, subscribeSettings, updateSettings, THEME_NAMES, THEME_COLORS, type Settings, type ThemeName } from '../utils/storage';
import { scenePreview } from '../utils/scenePreview';
import { useMotionPreference } from '../hooks/useMotionPreference';
import { IconCheck } from './icons';
import { motionAllowed } from '../utils/motion';

const themeClass = (theme: ThemeName) => `theme-${theme.toLowerCase()}`;

// Change the ink immediately. Only the illustration fades in, so a theme
// switch never puts a snapshot over the caret or the next character.
function applyTheme(theme: ThemeName) {
  const root = document.documentElement;
  if (root.classList.contains(themeClass(theme))) return;
  root.classList.remove(...THEME_NAMES.map(themeClass));
  root.classList.add(themeClass(theme));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
  if (motionAllowed() && !root.classList.contains('perf-mode')) {
    document.querySelector('.theme-layer')?.animate?.(
      [{ opacity: 0.25 }, { opacity: 1 }],
      { pseudoElement: '::before', duration: 300, easing: 'ease-out' },
    );
  }
}

/** How long the menu stays after a pointer pick, so the check can be seen to land. */
const PICK_LINGER_MS = 150;

const ThemeToggle: React.FC = () => {
  const [theme, setTheme] = useState<ThemeName>(() => {
    try { return getSettings().theme; } catch { return 'Void'; }
  });
  const [isOpen, setIsOpen] = useState(false);
  // The theme just picked with a pointer, while its check settles in.
  const [picked, setPicked] = useState<ThemeName | null>(null);
  const lingerRef = useRef<number | undefined>(undefined);
  const swatchRef = useRef<HTMLImageElement>(null);
  const spunFor = useRef(theme);
  useMotionPreference({ syncAttribute: true });
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  // True while this tab's own pick is being written to the settings store.
  const pickingHere = useRef(false);
  // A menu lingering after a pick is only a picture: closed to keys, pointers
  // and assistive tech, so the next letter typed reaches the passage.
  const live = isOpen && picked === null;

  const focusToggle = () => {
    wrapperRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  };

  // Dismiss on Escape or a click elsewhere, and hand focus back to the
  // toggle so keyboard users are never stranded on an unmounted node.
  useEffect(() => {
    if (!live) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
        focusToggle();
        return;
      }
      const step = { ArrowDown: 2, ArrowUp: -2, ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      const items = Array.from(wrapperRef.current?.querySelectorAll<HTMLButtonElement>('.theme-option') ?? []);
      if (!items.length) return;
      e.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(index + step + items.length) % items.length]?.focus();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    wrapperRef.current?.querySelector<HTMLButtonElement>('.theme-option[aria-pressed="true"]')?.focus();
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [live]);

  useEffect(() => {
    const settings = getSettings();
    applyTheme(settings.theme);
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('themeChanged', { detail: settings.theme }));
    }, 0);
    // The settings store, not the settingsChanged window event: the store also
    // hears a change made in another tab, and the scene behind the page
    // follows the store. Listening to the same thing keeps the two together.
    let shown: ThemeName = settings.theme;
    const unsubscribe = subscribeSettings((next: Settings) => {
      if (!next.theme) return;
      setTheme(next.theme);
      applyTheme(next.theme);
      // A pick in this tab announces itself in choose(). A change that came
      // from elsewhere still has to tell the typing surfaces to re-read the
      // palette, once.
      if (next.theme !== shown && !pickingHere.current) {
        window.dispatchEvent(new CustomEvent('themeChanged', { detail: next.theme }));
      }
      shown = next.theme;
    });
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  // Keep the landscape upright while the new swatch settles.
  useEffect(() => {
    if (spunFor.current === theme) return;
    spunFor.current = theme;
    if (!motionAllowed()) return;
    swatchRef.current?.animate?.(
      [{ transform: 'scale(0.78)' }, { transform: 'scale(1)' }],
      { duration: 230, easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)' },
    );
  }, [theme]);

  useEffect(() => () => window.clearTimeout(lingerRef.current), []);

  const setMenu = (open: boolean) => {
    window.clearTimeout(lingerRef.current);
    setPicked(null);
    setIsOpen(open);
  };

  const choose = (next: ThemeName, byPointer: boolean) => {
    setTheme(next);
    applyTheme(next);
    pickingHere.current = true;
    try {
      updateSettings({ theme: next });
    } finally {
      pickingHere.current = false;
    }
    window.dispatchEvent(new CustomEvent('themeChanged', { detail: next }));
    // Focus leaves at once either way. Only the picture of the menu waits, and
    // only for a pointer: keyboard picks close immediately.
    focusToggle();
    window.clearTimeout(lingerRef.current);
    if (byPointer && motionAllowed()) {
      setPicked(next);
      lingerRef.current = window.setTimeout(() => setMenu(false), PICK_LINGER_MS);
    } else {
      setMenu(false);
    }
  };

  return (
    <div ref={wrapperRef} className="theme-picker">
      <button
        type="button"
        className="act act-icon"
        aria-label={`${theme} theme, toggle theme`}
        aria-haspopup="menu"
        aria-expanded={live}
        title={`Theme: ${theme}`}
        onClick={() => setMenu(!live)}
      >
        <img ref={swatchRef} className="swatch" src={scenePreview(theme)} alt="" />
      </button>

      {isOpen && (
        <div className="theme-menu sheet" role={live ? 'menu' : undefined} aria-label="Color themes" inert={!live}>
          {THEME_NAMES.map(name => (
            <button
              key={name}
              type="button"
              className="theme-option"
              aria-label={name}
              aria-pressed={theme === name}
              data-picked={picked === name || undefined}
              onClick={(e) => choose(name, e.detail > 0)}
            >
              <img className="swatch" src={scenePreview(name)} alt="" />
              <span className="theme-option-name">{name}</span>
              {theme === name && <IconCheck className="theme-option-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ThemeToggle;
