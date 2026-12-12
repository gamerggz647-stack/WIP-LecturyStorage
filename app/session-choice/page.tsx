import { Suspense } from "react";
import LangSwitcher from "@/components/LangSwitcher";
import { LogoMark, Wordmark } from "@/components/Logo";
import ThemeToggle from "@/components/ThemeToggle";
import { ChoiceSkeleton } from "@/components/Skeleton";
import { getT } from "@/lib/i18n/server";
import { TIMEOUT_OPTIONS } from "@/lib/session-policy";
import { setSessionPolicy } from "./actions";

export default function SessionChoicePage() {
  return (
    <Suspense fallback={<ChoiceSkeleton />}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { t } = await getT();
  const labels: Record<number, string> = { 15: t.session.min15, 60: t.session.h1, 240: t.session.h4 };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <div className="fixed left-4 top-4 flex items-center gap-2.5">
        <LogoMark className="size-7" />
        <Wordmark />
      </div>
      <div className="fixed right-4 top-4 flex items-center gap-2">
        <LangSwitcher />
        <ThemeToggle />
      </div>
      <h1 className="page-title">{t.session.title}</h1>
      <p className="mt-2 text-sm text-muted">{t.session.subtitle}</p>

      <form action={setSessionPolicy} className="mt-6 space-y-3">
        <button
          name="policy"
          value="keep"
          className="w-full rounded-lg border p-4 text-left transition-colors hover:border-muted hover:bg-surface"
        >
          <span className="block font-medium">{t.session.keep}</span>
          <span className="block text-sm text-muted">{t.session.keepHint}</span>
        </button>

        <div className="rounded-lg border p-4">
          <p className="font-medium">{t.session.timer}</p>
          <p className="text-sm text-muted">{t.session.timerHint}</p>
          <div className="mt-3 flex gap-2">
            <select
              name="minutes"
              defaultValue="60"
              aria-label={t.session.after}
              className="input flex-1"
            >
              {TIMEOUT_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {labels[m]}
                </option>
              ))}
            </select>
            <button name="policy" value="timer" className="btn btn-primary">
              {t.session.continue}
            </button>
          </div>
        </div>
      </form>
    </main>
  );
}
