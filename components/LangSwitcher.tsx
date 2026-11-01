"use client";

import { useTransition } from "react";
import { setLang } from "@/app/actions/lang";
import { LANGS, LANG_LABEL } from "@/lib/i18n/dictionaries";
import { useLang, useT } from "@/lib/i18n/client";

export default function LangSwitcher() {
  const lang = useLang();
  const t = useT();
  const [pending, start] = useTransition();

  return (
    <div role="group" aria-label={t.common.language} className="flex gap-1">
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          disabled={pending}
          aria-pressed={l === lang}
          onClick={() => start(() => setLang(l))}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
            l === lang ? "bg-primary text-primary-fg" : "border text-muted hover:text-fg"
          }`}
        >
          {LANG_LABEL[l]}
        </button>
      ))}
    </div>
  );
}
