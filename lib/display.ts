/**
 * What the two Big Screen renderers (components/PdfDisplay, PptxDisplay)
 * share: the screen stays awake while a lecture is shown, and the slide that
 * is showing is remembered for the next presentation.
 */
import { useEffect } from "react";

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
