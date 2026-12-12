/**
 * What the Big Screen shares between its parts (components/BigScreen,
 * PdfDisplay, PptxDisplay): the screen stays awake while a lecture is shown,
 * the slide that is showing is remembered for the next presentation, and the
 * page can go full screen (F11 or F, or the button).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/**
 * Keeps the screen on while the component is mounted. Browsers release the
 * lock when the tab is hidden, so it is asked for again when the tab returns.
 * Where the Wake Lock API does not exist (an older browser, an insecure
 * address) nothing happens and the screen simply dims as usual.
 */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = async () => {
      try {
        const next = (await navigator.wakeLock?.request("screen")) ?? null;
        // Unmounted while the browser was still asking: give the lock back at once.
        if (disposed) void next?.release().catch(() => {});
        else lock = next;
      } catch {
        /* refused (low battery, not allowed): nothing to hold */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => {});
    };
  }, []);
}

/**
 * Remembers the slide from the Big Screen too (the phone does the same). A
 * lecture driven with a clicker, or with the phone's connection lost, is then
 * resumed at the right slide next time.
 */
export function usePageSave(sessionId: string | undefined, page: number) {
  useEffect(() => {
    if (!sessionId) return;
    const id = setTimeout(() => {
      void fetch("/api/control/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, page }),
        keepalive: true,
      }).catch(() => {});
    }, 1500);
    return () => clearTimeout(id);
  }, [sessionId, page]);
}

const noopSubscribe = () => () => {};

const FULLSCREEN_QUERY = "(display-mode: fullscreen)";

function subscribeFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  // The browser's own full screen (F11 pressed before this code could take it) is reported by this query.
  const query = window.matchMedia(FULLSCREEN_QUERY);
  query.addEventListener("change", onChange);
  return () => {
    document.removeEventListener("fullscreenchange", onChange);
    query.removeEventListener("change", onChange);
  };
}

/** Enters or leaves full screen. Only from a key press or a click: the browser refuses it otherwise. */
export function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}

const isFullscreen = () => !!document.fullscreenElement || window.matchMedia(FULLSCREEN_QUERY).matches;

/**
 * Full screen for the whole page.
 *
 * - `supported`: the browser lets this page go full screen (not iPhone Safari,
 *   not a page inside a frame that does not allow it). Show no button without it.
 * - `active`: the page is full screen now, whichever way it got there.
 * - `toggle()`: enters or leaves full screen. Browsers allow entering only in
 *   answer to a key press or click on this page, so it is not called from a
 *   timer or from a message that arrives over the network.
 * - `key: true` also takes over the F11 key: instead of the browser's own full
 *   screen (which the page cannot see or follow) the page asks for full screen
 *   itself. Exactly one component per page asks for this (the Big Screen
 *   page does); a second would undo the first. If a browser does not hand F11
 *   to the page, its own full screen still works.
 */
export function useFullscreen({ key = false }: { key?: boolean } = {}) {
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => !!document.fullscreenEnabled,
    () => false,
  );
  const active = useSyncExternalStore(subscribeFullscreen, isFullscreen, () => false);

  useEffect(() => {
    if (!key || !supported) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F11" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) return;
      e.preventDefault();
      toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [key, supported]);

  return { supported, active, toggle: toggleFullscreen };
}

/** Messages about full screen between the phone and the Big Screen. */
export type RemoteMsg = { type: "fullscreen" } | { type: "fullscreen-blocked" };

/**
 * Full screen asked for by the phone. Leaving always works. Entering without a
 * click on this PC works only if the browser allows automatic full screen for
 * this site; otherwise the next click or key press here does it (`asked`).
 */
export function useRemoteFullscreen() {
  const [asked, setAsked] = useState(false);

  /** False when the browser refused. */
  const request = useCallback(async () => {
    setAsked(false);
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      return true;
    }
    if (isFullscreen()) return true; // the browser's own F11: a page cannot leave it
    try {
      await document.documentElement.requestFullscreen();
      return true;
    } catch {
      setAsked(true);
      return false;
    }
  }, []);

  useEffect(() => {
    if (!asked) return;
    const go = () => {
      setAsked(false);
      void document.documentElement.requestFullscreen?.().catch(() => {});
    };
    window.addEventListener("click", go, true);
    window.addEventListener("keydown", go, true);
    return () => {
      window.removeEventListener("click", go, true);
      window.removeEventListener("keydown", go, true);
    };
  }, [asked]);

  return { asked, request };
}

/** Ends the presentation from the Big Screen. False when the server did not accept it. */
export async function endSession(sessionId: string) {
  const res = await fetch("/api/control/update", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, end: true }),
  }).catch(() => null);
  return !!res?.ok;
}
