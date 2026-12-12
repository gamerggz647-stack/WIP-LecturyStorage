/**
 * The app's colour themes. The colours themselves live in app/globals.css,
 * one `[data-theme="…"]` block each; this file holds what the code needs to
 * know about them: their names, which ones are dark, the colour of the
 * browser bar, and the small script that applies the saved choice before the
 * first paint.
 *
 * What is saved (localStorage "theme"): one of the names below, or "system"
 * (follow the device: Paper by day, Midnight by night). The older two-theme
 * versions saved "light" or "dark"; those still work.
 */

export const THEMES = ["paper", "midnight", "nord", "sepia", "contrast"] as const;
export type Theme = (typeof THEMES)[number];
export type ThemeChoice = Theme | "system";

export const THEME_KEY = "theme";

/** What "system" turns into on a light and on a dark device. */
export const SYSTEM_LIGHT: Theme = "paper";
export const SYSTEM_DARK: Theme = "midnight";

/** Saved by the two-theme versions of the app. */
const LEGACY: Record<string, Theme> = { light: "paper", dark: "midnight" };

/** The colour of the page in each theme (--page in app/globals.css): the browser bar takes it. */
export const PAGE_COLOR: Record<Theme, string> = {
  paper: "#fbfbf8",
  midnight: "#101814",
  nord: "#2e3440",
  sepia: "#f6efdf",
  contrast: "#000000",
};

export function isTheme(v: unknown): v is Theme {
  return typeof v === "string" && (THEMES as readonly string[]).includes(v);
}

/** The theme a saved choice (or none) stands for on this device. */
export function resolveTheme(saved: string | null | undefined, prefersDark: boolean): Theme {
  if (isTheme(saved)) return saved;
  if (saved && LEGACY[saved]) return LEGACY[saved];
  return prefersDark ? SYSTEM_DARK : SYSTEM_LIGHT;
}

/** True when the choice follows the device. */
export function followsSystem(saved: string | null | undefined): boolean {
  return !isTheme(saved) && !(saved && LEGACY[saved]);
}

/**
 * Runs in <head> before the first paint (app/layout.tsx):
 * - puts the theme on <html data-theme>, so there is no flash of the wrong colours;
 * - sets the colour of the browser bar to the colour of the page;
 * - sets the language of the document from the app's cookie.
 */
export const themeInitScript = `try{var r=document.documentElement,s=localStorage.getItem(${JSON.stringify(THEME_KEY)}),L=${JSON.stringify(LEGACY)},C=${JSON.stringify(PAGE_COLOR)},n=C[s]?s:L[s];if(!n)n=matchMedia("(prefers-color-scheme: dark)").matches?${JSON.stringify(SYSTEM_DARK)}:${JSON.stringify(SYSTEM_LIGHT)};r.dataset.theme=n;var m=document.querySelector('meta[name="theme-color"]');if(m)m.content=C[n];var c=document.cookie.match(/(?:^|;\\s*)lang=(\\w+)/);if(c&&/^(en|ru|uz)$/.test(c[1]))r.lang=c[1]}catch(e){}`;
