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
          className={`rounded-md px-2 py-1 text-xs ${
            l === lang ? "bg-black text-white" : "border text-neutral-600"
          }`}
        >
          {LANG_LABEL[l]}
        </button>
      ))}
    </div>
  );
}
