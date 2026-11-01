"use client";

import { useT } from "@/lib/i18n/client";
import { IconMoon, IconSun } from "@/components/Icons";

export default function ThemeToggle() {
  const t = useT();

  function toggle() {
    const root = document.documentElement;
    const current = root.dataset.theme;
    const isDark = current
      ? current === "dark"
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
    const next = isDark ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      /* storage unavailable: the choice lasts until reload */
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={t.common.theme}
      title={t.common.theme}
      className="icon-btn border"
    >
      <IconSun className="theme-sun size-4" />
      <IconMoon className="theme-moon size-4" />
    </button>
  );
}
