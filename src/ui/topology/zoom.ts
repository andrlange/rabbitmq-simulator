/**
 * Zoom scale of the canvas. What the user sees as 100 % is one zoom step further out than
 * React Flow's scale 1, so more of the topology fits next to the panels.
 */

/** Factor of one click on the zoom buttons (fixed in React Flow). */
export const ZOOM_STEP = 1.2;

/** React Flow scale that is shown as 100 %. */
export const BASE_ZOOM = 1 / ZOOM_STEP;

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2;

/** Zoom relative to the base, in whole percent. */
export function zoomPercent(zoom: number): number {
  return Math.round((zoom / BASE_ZOOM) * 100);
}
