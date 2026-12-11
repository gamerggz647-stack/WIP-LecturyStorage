/**
 * Small rules of the phone remote (components/ControlPanel) and of the Big
 * Screen renderers that need no browser: the swipe gesture, the geometry of
 * the slide strip and the reading of a "goto" message.
 *
 * This module must stay import-free: it is bundled into client components and
 * loaded on its own by tests/remote.test.mjs.
 */

/** Shortest horizontal travel of a finger that counts as a swipe (CSS pixels). */
export const SWIPE_MIN_PX = 48;

/**
 * The slide step a finished touch asks for: 1 for a swipe to the left (the
 * next slide), -1 for a swipe to the right (the previous one), null for a
 * tap, a short movement or a mostly vertical one (the page is being scrolled).
 */
export function swipeStep(dx: number, dy: number): 1 | -1 | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 1 : -1;
}

/** Nominal width of a slide thumbnail (CSS pixels). Wide slides end up a little wider, tall ones narrower. */
export const TILE_WIDTH = 72;
/** Thumbnails on each side of the middle of the strip that are drawn as real previews. */
export const THUMB_REACH = 8;

/** The size of one slide thumbnail for a slide of `ratio` (width / height). */
export function tileSize(ratio: number): { w: number; h: number } {
  // A ratio far outside this range comes from a broken message; the strip then uses 16:9.
  const r = Number.isFinite(ratio) && ratio > 0 ? Math.min(Math.max(ratio, 0.5), 3) : 16 / 9;
  const h = Math.min(Math.max(Math.round(TILE_WIDTH / r), 44), 96);
  return { w: Math.round(h * r), h };
}

/** Is slide `n` close enough to the middle of the strip to be drawn as a preview? */
export function nearCenter(n: number, center: number, reach = THUMB_REACH): boolean {
  return Math.abs(n - center) <= reach;
}

/**
 * The page a "goto" message asks for, or null when the payload is not a usable
 * page number. Realtime payloads are input from the network: they are checked,
 * and clamped to the document once it is known (`pages` > 0).
 */
export function gotoPage(value: unknown, pages: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const n = Math.trunc(value);
  if (n < 1) return null;
  return pages > 0 ? Math.min(n, pages) : n;
}

/**
 * The slide a new presentation starts at, from the number its last one
 * remembered. That number was written by a display and read from the database:
 * anything that is not a whole positive number means the first slide.
 */
export function startPage(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : 1;
}

/**
 * Position and slide of the strip. Its tiles lie end to end `step` pixels
 * apart, and it has as much room before the first tile as after the last one
 * (half the visible width), so any tile can stand in the middle.
 */

/** The scroll position that puts slide `n` (1-based) in the middle of the strip. */
export function centerScroll(n: number, step: number): number {
  return (n - 1) * step;
}

/** The slide (1-based) that lies in the middle of the strip at `scrollLeft`. */
export function centerSlide(scrollLeft: number, step: number): number {
  return Math.max(1, Math.floor(scrollLeft / step) + 1);
}
