"use client";

import { useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { dictionaries, isLang, type Lang } from "@/lib/i18n/dictionaries";
import { IconAlert } from "@/components/Icons";

/** The language of the document. The small script in app/layout.tsx writes it there before the first paint. */
function documentLanguage(): Lang {
  const lang = document.documentElement.lang;
  return isLang(lang) ? lang : "en";
}
const useDocumentLanguage = (): Lang => useSyncExternalStore(() => () => {}, documentLanguage, () => "en");

/**
 * The page shown when a page of the app fails (app/error.tsx and app/(app)/error.tsx).
 *
 * The words come straight from the dictionaries: this page is shown outside the
 * part of the app that hands them out, because the failure may have happened there.
 *
 * `fill`: alone on the screen, in the middle; otherwise inside the frame of the library.
 */
export default function ErrorView({ reset, fill = false }: { reset: () => void; fill?: boolean }) {
  const t = dictionaries[useDocumentLanguage()];
  const router = useRouter();
  const [retrying, startRetry] = useTransition();

  // Ask the server for the page again, then let the failed part try once more.
  function retry() {
    startRetry(() => {
      router.refresh();
      reset();
    });
  }

  return (
    <div className={fill ? "grid min-h-dvh place-items-center p-6" : "py-10"}>
      <div role="alert" className="mx-auto flex w-full max-w-md flex-col items-center gap-3 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-surface-2 text-primary">
          <IconAlert className="size-7" />
        </span>
        <h1 className="text-2xl font-semibold">{t.pages.wrong}</h1>
        <p className="text-sm leading-relaxed text-muted">{t.pages.wrongHint}</p>
        <div className="mt-2 flex gap-3">
          <button type="button" onClick={retry} disabled={retrying} className="btn btn-primary">
            {t.pages.retry}
          </button>
          <Link href="/" className="btn btn-secondary">
            {t.pages.home}
          </Link>
        </div>
      </div>
    </div>
  );
}
