"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useT } from "@/lib/i18n/client";
import { IconInstall } from "@/components/Icons";

/** The colour of the page in the app's two themes (app/globals.css, --page). */
const PAGE_LIGHT = "#ffffff";
const PAGE_DARK = "#0b1428";

/** True in the dark theme: the saved choice, or else the system setting. */
function isDark() {
  const chosen = document.documentElement.dataset.theme;
  return chosen ? chosen === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/**
 * Keeps <meta name="theme-color"> on the colour of the page. It is the colour
 * of the browser's address bar on a phone and of the title bar of the installed
 * app. The inline script in app/layout.tsx sets it before the first paint; this
 * follows every later change of the theme.
 */
export function ThemeColor() {
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    const apply = () => meta.setAttribute("content", isDark() ? PAGE_DARK : PAGE_LIGHT);
    apply();
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    // The theme button writes its choice to data-theme on <html>.
    const watcher = new MutationObserver(apply);
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    system.addEventListener("change", apply);
    return () => {
      watcher.disconnect();
      system.removeEventListener("change", apply);
    };
  }, []);
  return null;
}

/**
 * Registers public/sw.js, whose only job is the "You are offline" page.
 * In the built app only: in development the program files change on every save.
 * A secure address is needed (https:, or the computer's own localhost).
 */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !window.isSecureContext || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // No worker: everything works, only the offline page is missing.
    });
  }, []);
  return null;
}

/** What a browser that can install the app sends first (beforeinstallprompt). */
type InstallOffer = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// The browser announces its offer once per visit, sometimes before this code
// has loaded. The small script in app/layout.tsx keeps that early event here.
const EARLY_OFFER = "__lectureInstallOffer";
declare global {
  interface Window {
    [EARLY_OFFER]?: Event;
  }
}

let offer: InstallOffer | null = null;
const watchers = new Set<() => void>();

function keepOffer(event: Event) {
  offer = event as InstallOffer;
  watchers.forEach((watch) => watch());
}

function clearOffer() {
  offer = null;
  watchers.forEach((watch) => watch());
}

function watchOffer(change: () => void) {
  watchers.add(change);
  const early = window[EARLY_OFFER];
  if (early) keepOffer(early);
  window.addEventListener("beforeinstallprompt", keepOffer);
  return () => {
    watchers.delete(change);
    window.removeEventListener("beforeinstallprompt", keepOffer);
  };
}

const useOffer = () => useSyncExternalStore(watchOffer, () => offer, () => null);

/** True on an iPhone or iPad, whose browsers have no install prompt: the app is added from the Share menu. */
function isIos() {
  // iPadOS introduces itself as a Mac; only its touchscreen gives it away.
  const tablet = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || tablet;
}
const useIos = () => useSyncExternalStore(() => () => {}, isIos, () => false);

/** True when the app already runs as an installed app, without the browser's own window. */
function isInstalled() {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}
function watchInstalled(change: () => void) {
  const display = window.matchMedia("(display-mode: standalone)");
  display.addEventListener("change", change);
  return () => display.removeEventListener("change", change);
}
const useInstalled = () => useSyncExternalStore(watchInstalled, isInstalled, () => false);

/** "Install app" in the menu of the library, when the browser offers to install the app. */
export function InstallPrompt() {
  const t = useT();
  const current = useOffer();
  const ios = useIos();
  const installed = useInstalled();
  const [hint, setHint] = useState(false);

  useEffect(() => {
    window.addEventListener("appinstalled", clearOffer);
    return () => window.removeEventListener("appinstalled", clearOffer);
  }, []);

  if (installed || (!current && !ios)) return null;

  async function install() {
    if (!current) {
      setHint(true); // iPhone or iPad: say where the browser keeps "Add to Home Screen".
      return;
    }
    try {
      await current.prompt();
      await current.userChoice;
    } catch {
      // The browser took its offer back.
    } finally {
      // Whichever way the user answered, this offer has been used.
      clearOffer();
    }
  }

  return (
    <div className="px-2 pb-4">
      <button type="button" onClick={install} className="btn btn-secondary w-full justify-start px-3">
        <IconInstall className="size-4" />
        {t.pwa.install}
      </button>
      {hint && (
        <p role="status" className="mt-2 text-xs leading-relaxed text-muted">
          {t.pwa.ios}
        </p>
      )}
    </div>
  );
}
