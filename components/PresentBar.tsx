"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { useFullscreen } from "@/lib/display";
import { IconChevronLeft, IconChevronRight, IconExpand, IconShrink } from "@/components/Icons";

/** How long the bar stays after the last mouse move or touch (ms), and when it first appears. */
const IDLE_MS = 2500;
const FIRST_MS = 6000;

/**
 * The controls over a presentation on the Big Screen: back, "2 of 4", next,
 * and Full screen (with its key, F11, written on it). They appear when the
 * mouse moves or the screen is touched and go away after a few seconds, taking
 * the mouse pointer with them, so the slide is all the audience sees. They
 * are also shown for the first few seconds, so the presenter finds Full screen.
 *
 * The buttons never take keyboard focus: a clicker sends Space and Enter, and
 * those must turn the page, not press whichever button was clicked last.
 */
export default function PresentBar({
  page,
  pages,
  onStep,
  onEnd,
  asked,
}: {
  page: number;
  pages: number;
  /** -1 for back, 1 for next */
  onStep: (delta: number) => void;
  /** Ends the session; false when it did not work */
  onEnd: () => Promise<boolean>;
  /** The phone asked for full screen and the browser wants a click here */
  asked: boolean;
}) {
  const t = useT();
  const { supported, active, toggle } = useFullscreen();
  const [awake, setAwake] = useState(true);
  // Two clicks, not window.confirm(): a browser dialog would drop full screen.
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const id = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(id);
  }, [confirming]);

  async function endClick() {
    setFailed(false);
    if (!confirming) return setConfirming(true);
    setConfirming(false);
    if (!(await onEnd())) setFailed(true);
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> = setTimeout(() => setAwake(false), FIRST_MS);
    let last = 0;
    const wake = () => {
      const now = Date.now();
      if (now - last < 150) return; // a moving mouse fires dozens of events a second
      last = now;
      setAwake(true);
      clearTimeout(timer);
      timer = setTimeout(() => setAwake(false), IDLE_MS);
    };
    window.addEventListener("mousemove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("touchstart", wake, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("mousemove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("touchstart", wake);
    };
  }, []);

  // No mouse pointer over a slide that nobody is pointing at.
  useEffect(() => {
    document.body.style.cursor = awake ? "" : "none";
    return () => {
      document.body.style.cursor = "";
    };
  }, [awake]);

  const keep = (e: React.MouseEvent) => e.preventDefault(); // a click does not move the focus here
  const btn = "grid size-9 place-items-center rounded-md hover:bg-ink-line disabled:opacity-40 disabled:hover:bg-transparent";

  return (
    <>
    {(asked || failed) && (
      <p role="alert" className="fixed inset-x-0 top-4 z-[70] mx-auto w-fit rounded-lg bg-ink px-4 py-2 text-sm text-ink-fg">
        {failed ? t.control.failed : t.present.fullscreenBlocked}
      </p>
    )}
    <div
      className={`fixed inset-x-0 bottom-4 z-[70] flex justify-center px-4 transition-opacity duration-200 ${
        awake ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      <div
        role="toolbar"
        aria-label={t.present.controls}
        className="flex items-center gap-0.5 rounded-lg border border-ink-line bg-ink p-1 text-ink-fg shadow-xl"
      >
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={keep}
          onClick={() => onStep(-1)}
          disabled={page <= 1}
          aria-label={t.control.prev}
          title={t.control.prev}
          className={btn}
        >
          <IconChevronLeft className="size-5" />
        </button>
        <span className="min-w-20 px-2 text-center text-sm tabular-nums" aria-live="off">
          {pages ? t.present.pageOf.replace("{n}", String(page)).replace("{total}", String(pages)) : "…"}
        </span>
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={keep}
          onClick={() => onStep(1)}
          disabled={!pages || page >= pages}
          aria-label={t.control.next}
          title={t.control.next}
          className={btn}
        >
          <IconChevronRight className="size-5" />
        </button>
        {supported && (
          <>
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-ink-line" />
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={keep}
              onClick={toggle}
              aria-pressed={active}
              title={`${active ? t.present.exitFullscreen : t.present.fullscreen} (${t.present.fullscreenKey})`}
              className="flex h-9 items-center gap-2 rounded-md px-2.5 text-sm hover:bg-ink-line"
            >
              {active ? <IconShrink className="size-4" /> : <IconExpand className="size-4" />}
              <span>{active ? t.present.exitFullscreen : t.present.fullscreen}</span>
              {!active && (
                <kbd className="rounded border border-ink-line px-1.5 text-xs font-medium text-ink-muted">
                  {t.present.fullscreenKey}
                </kbd>
              )}
            </button>
          </>
        )}
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-ink-line" />
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={keep}
          onClick={endClick}
          className="h-9 rounded-md px-2.5 text-sm hover:bg-ink-line"
        >
          {confirming ? t.present.endAgain : t.control.end}
        </button>
      </div>
    </div>
    </>
  );
}
