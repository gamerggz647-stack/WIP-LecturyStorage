"use client";

import { useTransition } from "react";
import { setLang } from "@/app/actions/lang";
import { LANGS, LANG_LABEL } from "@/lib/i18n/dictionaries";
import { useLang, useT } from "@/lib/i18n/client";

/** EN · RU · UZ as one segmented control: the chosen language is the filled segment. */
export default function LangSwitcher() {
  const lang = useLang();
  const t = useT();
  const [pending, start] = useTransition();

  return (
    <div role="group" aria-label={t.common.language} className="inline-flex rounded-md border p-0.5">
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          disabled={pending}
          aria-pressed={l === lang}
          onClick={() => start(() => setLang(l))}
          className={`h-6 rounded-[0.25rem] px-2 text-xs font-medium transition-colors ${
            l === lang ? "bg-surface-2 font-semibold text-fg" : "text-muted hover:text-fg"
          }`}
        >
          {LANG_LABEL[l]}
        </button>
      ))}
    </div>
  );
}
