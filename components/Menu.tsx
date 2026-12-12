"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconMore } from "@/components/Icons";

/** Room the menu needs below its button before it opens upward instead (px). */
const ROOM = 160;

/**
 * A small "more" menu (three dots). The menu is drawn on <body> and placed
 * from the button's position, so no list frame, however it clips its
 * contents, can cut it off. It closes on a click outside, Escape, scrolling,
 * resizing, and after an item is chosen.
 */
export function Menu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ right: number; top?: number; bottom?: number } | null>(null);

  const close = useCallback(() => setAt(null), []);

  function toggle() {
    if (at) return close();
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const right = Math.max(8, window.innerWidth - r.right);
    if (window.innerHeight - r.bottom > ROOM) setAt({ right, top: r.bottom + 4 });
    else setAt({ right, bottom: window.innerHeight - r.top + 4 });
  }

  useEffect(() => {
    if (!at) return;
    const onDown = (e: Event) => {
      const n = e.target as Node;
      if (!panel.current?.contains(n) && !button.current?.contains(n)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      button.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at, close]);

  // The first item takes the focus, so the keyboard can use the menu at once.
  useLayoutEffect(() => {
    if (at) panel.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [at]);

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={toggle}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={!!at}
        className="icon-btn"
      >
        <IconMore className="size-4" />
      </button>
      {at &&
        createPortal(
          <div
            ref={panel}
            role="menu"
            aria-label={label}
            style={{ position: "fixed", right: at.right, top: at.top, bottom: at.bottom }}
            className="z-50 min-w-44 rounded-lg border bg-page p-1 shadow-xl"
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  );
}

/** One entry of a Menu. */
export function MenuItem({
  onClick,
  icon,
  danger = false,
  children,
}: {
  onClick: () => void;
  icon?: ReactNode;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm hover:bg-surface-2 ${
        danger ? "text-danger" : ""
      }`}
    >
      {icon}
      {children}
    </button>
  );
}
