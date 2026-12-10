// The one question scripted motion asks before it moves anything. SEO.astro
// and useMotionPreference keep the attribute in step with both the setting and
// the system's reduced-motion preference.
export const motionAllowed = (): boolean =>
  typeof document !== 'undefined' && document.documentElement.getAttribute('data-motion') !== 'off';
