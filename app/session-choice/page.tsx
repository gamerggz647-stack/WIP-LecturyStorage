import { Suspense } from "react";
import LangSwitcher from "@/components/LangSwitcher";
import { getT } from "@/lib/i18n/server";
import { TIMEOUT_OPTIONS } from "@/lib/session-policy";
import { setSessionPolicy } from "./actions";

export default function SessionChoicePage() {
  return (
    <Suspense fallback={null}>
      <Content />
    </Suspense>
  );
}

async function Content() {
  const { t } = await getT();
  const labels: Record<number, string> = { 15: t.session.min15, 60: t.session.h1, 240: t.session.h4 };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <div className="fixed right-4 top-4">
        <LangSwitcher />
      </div>
      <h1 className="text-2xl font-semibold">{t.session.title}</h1>
      <p className="mt-2 text-sm text-neutral-600">{t.session.subtitle}</p>

      <form action={setSessionPolicy} className="mt-6 space-y-3">
        <button
          name="policy"
          value="keep"
          className="w-full rounded-lg border p-4 text-left hover:bg-neutral-50"
        >
          <span className="block font-medium">{t.session.keep}</span>
          <span className="block text-sm text-neutral-500">{t.session.keepHint}</span>
        </button>

        <div className="rounded-lg border p-4">
          <p className="font-medium">{t.session.timer}</p>
          <p className="text-sm text-neutral-500">{t.session.timerHint}</p>
          <div className="mt-3 flex gap-2">
            <select
              name="minutes"
              defaultValue="60"
              aria-label={t.session.after}
              className="flex-1 rounded-lg border bg-transparent px-3 py-2"
            >
              {TIMEOUT_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {labels[m]}
                </option>
              ))}
            </select>
            <button name="policy" value="timer" className="rounded-lg bg-black px-4 py-2 text-white">
              {t.session.continue}
            </button>
          </div>
        </div>
      </form>
    </main>
  );
}
