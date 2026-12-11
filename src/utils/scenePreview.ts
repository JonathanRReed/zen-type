import type { ThemeName } from './storage';

// Use the same content-hashed files as the CSS fallback for each scene.
export function scenePreview(theme: ThemeName): string {
  return new URL(`../assets/scenes/${theme.toLowerCase()}-small.webp?no-inline`, import.meta.url).href;
}
