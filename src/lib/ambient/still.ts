// The scene on screen, for anything that wants a still of it (the saved
// result card). Kept apart from the renderer so asking for a still does not
// pull the shader source into the caller's bundle.

export interface SceneStill {
  /**
   * Draw a calm still of the current scene into a 2D context, composed for a
   * `pixelWidth` x `pixelHeight` frame and placed at (x, y, w, h) in the
   * context's own units. Returns false when there is nothing to draw, or
   * when the scene does not yet show `theme` in the colours the page has
   * now (right after a switch, before the scene has caught up).
   */
  drawStill(target: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, pixelWidth: number, pixelHeight: number, theme: string): boolean;
}

let current: SceneStill | null = null;

export function setActiveScene(scene: SceneStill | null): void {
  current = scene;
}

export function clearActiveScene(scene: SceneStill): void {
  if (current === scene) current = null;
}

export function activeScene(): SceneStill | null {
  return current;
}
