import { Suspense } from "react";
import { login } from "@/app/login/actions";
import QrLogin from "@/components/QrLogin";
import LangSwitcher from "@/components/LangSwitcher";
import { getT } from "@/lib/i18n/server";

type SP = Promise<{ error?: string | string[]; reason?: string | string[] }>;
const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);

export default function LoginPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<main className="mx-auto flex min-h-screen w-full max-w-md items-center p-6">…</main>}>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}

async function LoginContent({ searchParams }: { searchParams: SP }) {
  const { t } = await getT();
  const params = await searchParams;
  const error = first(params.error);
  const timedOut = first(params.reason) === "timeout";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center p-6">
      <div className="fixed right-4 top-4">
        <LangSwitcher />
      </div>
      <h1 className="text-2xl font-semibold">{t.login.title}</h1>
      <p className="mt-2 text-sm text-neutral-600">{t.login.subtitle}</p>
      {timedOut && (
        <p role="status" className="mt-4 rounded-lg bg-neutral-100 px-3 py-2 text-sm text-neutral-700">
          {t.login.timedOut}
        </p>
      )}
      <form action={login} className="mt-6 space-y-4">
        <label className="block space-y-1 text-sm">
          <span>{t.login.email}</span>
          <input name="email" type="email" autoComplete="email" required className="w-full rounded-lg border px-3 py-2" />
        </label>
        <label className="block space-y-1 text-sm">
          <span>{t.login.password}</span>
          <input name="password" type="password" autoComplete="current-password" required className="w-full rounded-lg border px-3 py-2" />
        </label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button className="w-full rounded-lg bg-black px-4 py-2 text-white">{t.login.submit}</button>
      </form>
      <div className="my-6 flex items-center gap-3 text-xs text-neutral-400">
        <span className="h-px flex-1 bg-neutral-200" />
        <span>{t.login.orPhone}</span>
        <span className="h-px flex-1 bg-neutral-200" />
      </div>
      <QrLogin />
    </main>
  );
}
