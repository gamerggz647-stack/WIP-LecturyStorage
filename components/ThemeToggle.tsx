"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { IconCheck, IconPalette } from "@/components/Icons";
import { THEMES, THEME_KEY, followsSystem, resolveTheme, type ThemeChoice } from "@/lib/themes";

/** What this browser has saved: a theme name, or "system". */
function savedChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (followsSystem(saved)) return "system";
    return resolveTheme(saved, false);
  } catch {
    return "system";
  }
}

function choose(choice: ThemeChoice) {
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = resolveTheme(choice === "system" ? null : choice, dark);
  try {
    if (choice === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* storage unavailable: the choice lasts until reload */
  }
}

/**
 * The theme menu: System plus the five themes, each with a small preview.
 * `direction` is where the menu opens, `align` which edge of the button it
 * lines up with.
 */
export default function ThemeToggle({
  direction = "down",
  align = "end",
}: {
  direction?: "up" | "down";
  align?: "start" | "end";
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<ThemeChoice>("system");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(choice: ThemeChoice) {
    choose(choice);
    setCurrent(choice);
    setOpen(false);
  }

  const options: ThemeChoice[] = ["system", ...THEMES];

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!open) setCurrent(savedChoice()); // what this browser has saved, read as the menu opens
          setOpen((v) => !v);
        }}
        aria-label={t.common.theme}
        title={t.common.theme}
        aria-haspopup="menu"
        aria-expanded={open}
        className="icon-btn border"
      >
        <IconPalette className="size-4" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t.common.theme}
          className={`absolute z-[110] w-48 rounded-lg border bg-page p-1 shadow-xl ${
            direction === "up" ? "bottom-full mb-2" : "top-full mt-2"
          } ${align === "end" ? "right-0" : "left-0"}`}
        >
          {options.map((o) => (
            <button
              key={o}
              type="button"
              role="menuitemradio"
              aria-checked={o === current}
              onClick={() => pick(o)}
              className="flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm hover:bg-surface-2"
            >
              {o === "system" ? (
                <span className="swatch swatch-system" aria-hidden="true" />
              ) : (
                <span className="swatch" data-theme={o} aria-hidden="true" />
              )}
              <span className="flex-1">{t.themes[o]}</span>
              {o === current && <IconCheck className="size-4 text-fg" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
