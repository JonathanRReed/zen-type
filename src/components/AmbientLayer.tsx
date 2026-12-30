import React, { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useSettings } from '../hooks/useSettings';
import { useMotionPreference } from '../hooks/useMotionPreference';
import { AmbientRenderer, resolveColor, type AmbientPalette } from '../lib/ambient/renderer';
import { THEME_INDEX } from '../lib/ambient/shader';
import { warmGraphics } from '../lib/ambient/warm';
import type { ThemeName } from '../utils/storage';
import { feel, onFeel, type FeelDetail } from '../utils/feel';
import { motionAllowed } from '../utils/motion';

const NATIVE_ECHO = {
  Aurora: 'light',
  Ocean: 'water',
  Forest: 'growth',
  Ember: 'heat',
  Sakura: 'growth',
} as const;

// The living background. A WebGL2 canvas that draws the current theme's
// scene; the CSS gradient on .theme-layer underneath is what paints before
// this mounts and what stays if WebGL is unavailable.

const BASE_BY_THEME: Record<ThemeName, [number, number, number]> = {
  Void: [0.043, 0.035, 0.086],
  Cosmic: [0.027, 0.016, 0.078],
  Aurora: [0.02, 0.043, 0.094],
  Ocean: [0.024, 0.086, 0.141],
  Glacier: [0.055, 0.133, 0.188],
  Forest: [0.024, 0.078, 0.063],
  Ember: [0.086, 0.039, 0.024],
  Sakura: [0.114, 0.075, 0.133],
  Washi: [0.937, 0.914, 0.863],
  Clay: [0.949, 0.933, 0.898],
};

function readPalette(theme: ThemeName): AmbientPalette {
  return {
    base: BASE_BY_THEME[theme],
    accent: resolveColor('var(--theme-accent)', [0.77, 0.65, 0.9]),
    accent2: resolveColor('var(--theme-accent-2)', [0.61, 0.81, 0.85]),
    text: resolveColor('var(--rp-text)', [0.88, 0.87, 0.96]),
  };
}

// The scene moves with the display, up to 60 frames a second: at 30 the
// drifting dust visibly stepped next to a caret moving at the screen's own
// rate. Phones get a smaller buffer; the renderer shrinks it further by
// itself on a GPU that cannot keep up.
const sceneBudget = () => ({ fps: 60, scale: window.innerWidth < 720 ? 0.45 : 0.5 });

// Modal sheets and the draft editor lock scrolling while they cover the stage.
const sceneCovered = () => document.hidden || document.body.style.overflow === 'hidden'
  || document.documentElement.matches('[data-below="on"], [data-paused="true"]');

/** How the scene answers each moment (see src/utils/feel.ts). */
function answer(renderer: AmbientRenderer, { kind, x, y, echo }: FeelDetail, theme: ThemeName): void {
  switch (kind) {
    case 'echo':
      if (!echo || !motionAllowed()) break;
      if (theme === 'Washi' || theme === 'Clay') renderer.ripple(x, y, 1.25, 0, 0.25, 3);
      else if ((theme === 'Void' || theme === 'Cosmic') && echo.kind === 'moon') renderer.ripple(x, y, 1, 2, 0.3, 1);
      else if (theme === 'Glacier' && echo.kind === 'frost') renderer.ripple(x, y, 1, 2, 0.24, 2);
      else if (theme in NATIVE_ECHO && NATIVE_ECHO[theme as keyof typeof NATIVE_ECHO] === echo.kind) {
        renderer.ripple(x, y, 1.25, 1, 0.34, 4);
      } else renderer.ripple(x, y, 1, 1, 0.32, 4);
      break;
    case 'word':
      renderer.ripple(x, y, 1, 0, 0.42);
      break;
    case 'sentence':
      renderer.ripple(x, y, 0.85, 1, 0.5);
      break;
    case 'poke':
      renderer.ripple(x, y, 1, 1, 0.5);
      break;
    case 'finish':
      renderer.ripple(x, y, 1.3, 2, 0.62);
      renderer.bumpEnergy(0.6);
      break;
    case 'best':
      renderer.ripple(x, y, 1.6, 2, 0.7);
      renderer.bumpEnergy(1);
      window.setTimeout(() => renderer.ripple(x, y, 1.1, 0, 0.5), 220);
      window.setTimeout(() => renderer.ripple(x, y, 0.8, 1, 0.38), 440);
      break;
    case 'miss':
      break;
  }
}

/**
 * A press on the scene itself, not on anything in front of it: the page
 * background, the empty stage around the passage, Zen Mode's open sky.
 */
const isOpenScene = (target: EventTarget | null): boolean =>
  target instanceof Element && (
    target === document.body
    || target === document.documentElement
    || target.matches('.stage, .quote-stage, .theme-layer, .ambient-layer, .zen-stage, .zen-canvas')
  );

const AmbientLayer: React.FC = () => {
  const settings = useSettings();
  const { reducedMotion } = useMotionPreference();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<AmbientRenderer | null>(null);
  const [ready, setReady] = useState(false);
  const theme = settings.theme;
  const motion = !reducedMotion && !settings.performanceMode;

  const onSceneFeel = useEffectEvent((renderer: AmbientRenderer, detail: FeelDetail) => {
    answer(renderer, detail, theme);
  });

  const connect = useEffectEvent(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new AmbientRenderer(canvas);
    if (!renderer.supported) return;
    renderer.onFirstFrame = () => setReady(true);
    rendererRef.current = renderer;
    if (import.meta.env.DEV) {
      (window as unknown as { __ambient?: AmbientRenderer }).__ambient = renderer;
    }
    renderer.setTheme(THEME_INDEX[theme], readPalette(theme));
    // Configure the first frame before starting; readiness only controls its fade-in.
    renderer.setOptions({ motion, ...sceneBudget() });
    renderer.resize();
    if (!sceneCovered()) renderer.start();

    const onResize = () => {
      renderer.setOptions(sceneBudget());
      renderer.resize();
    };
    const onMove = (e: PointerEvent) => {
      renderer.setCursor(e.clientX / window.innerWidth, 1 - e.clientY / window.innerHeight);
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.hasAttribute?.('data-typing-surface') && !e.metaKey && !e.ctrlKey) renderer.bumpEnergy(0.25);
    };
    const onVisibility = () => {
      if (sceneCovered()) renderer.stop();
      else renderer.start();
    };
    const coverage = new MutationObserver(onVisibility);
    coverage.observe(document.documentElement, { attributeFilter: ['data-below', 'data-paused'] });
    coverage.observe(document.body, { attributeFilter: ['style'] });
    const offFeel = onFeel((detail) => onSceneFeel(renderer, detail));
    const onPress = (e: PointerEvent) => {
      if (e.button !== 0 || !isOpenScene(e.target)) return;
      feel('poke', e.clientX / window.innerWidth, e.clientY / window.innerHeight);
    };
    window.addEventListener('pointerdown', onPress, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('keydown', onKey, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKey, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', onPress);
      coverage.disconnect();
      offFeel();
      renderer.dispose();
      rendererRef.current = null;
    };
  });

  useEffect(() => {
    const root = document.documentElement;
    const isTyping = () => root.getAttribute('data-typing') === 'on';
    const cleanups: Array<() => void> = [];
    // Starting WebGL can hold up the next paint. Keep the CSS scene in place
    // if idle hydration happens during a typing burst.
    const whenQuiet = (next: () => void) => {
      if (!isTyping()) {
        next();
        return;
      }
      const observer = new MutationObserver(() => {
        if (isTyping()) return;
        observer.disconnect();
        next();
      });
      observer.observe(root, { attributeFilter: ['data-typing'] });
      cleanups.push(() => observer.disconnect());
    };
    cleanups.push(warmGraphics(whenQuiet, () => {
      const disconnect = connect();
      if (disconnect) cleanups.push(disconnect);
    }));
    return () => cleanups.forEach(cleanup => cleanup());
  }, []);

  useEffect(() => {
    rendererRef.current?.setTheme(THEME_INDEX[theme], readPalette(theme));
  }, [theme]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setOptions({ motion, ...sceneBudget() });
    if (sceneCovered()) renderer.stop();
  }, [motion]);

  return (
    <canvas
      ref={canvasRef}
      className={`ambient-layer${ready ? ' is-ready' : ''}`}
      aria-hidden="true"
    />
  );
};

export default AmbientLayer;
