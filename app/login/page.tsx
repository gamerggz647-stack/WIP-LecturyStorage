import { Suspense } from "react";
import { login } from "@/app/login/actions";
import QrLogin from "@/components/QrLogin";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import PasswordField from "@/components/PasswordField";
import EduIllustration from "@/components/EduIllustration";
import { IconBook, IconMail } from "@/components/Icons";
import { getT } from "@/lib/i18n/server";

type SP = Promise<{ error?: string | string[]; reason?: string | string[] }>;
const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);

export default function LoginPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center p-6 text-muted">…</main>}>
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
    <main className="grid min-h-screen lg:grid-cols-2">
      <aside aria-hidden="true" className="hidden items-center justify-center bg-surface p-10 lg:flex">
        <EduIllustration className="h-auto w-full max-w-[560px]" />
      </aside>

      <section className="flex items-center justify-center p-6">
        <div className="fixed right-4 top-4 flex items-center gap-2">
          <LangSwitcher />
          <ThemeToggle />
        </div>

        <div className="w-full max-w-sm">
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold">
            <IconBook className="size-7 text-primary" />
            {t.login.title}
          </h1>

          {timedOut && (
            <p role="status" className="mt-5 rounded-lg bg-surface-2 px-3 py-2 text-sm">
              {t.login.timedOut}
            </p>
          )}

          <form action={login} className="mt-8 space-y-4">
            <div className="space-y-1.5 text-sm">
              <label htmlFor="email" className="block font-medium">
                {t.login.email}
              </label>
              <div className="relative">
                <IconMail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  className="input pl-10"
                />
              </div>
            </div>
            <PasswordField label={t.login.password} />
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <button className="btn btn-primary h-11 w-full text-[0.9375rem]">{t.login.submit}</button>
          </form>

          <div className="my-7 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-line" />
            <span>{t.login.orPhone}</span>
            <span className="h-px flex-1 bg-line" />
          </div>
          <QrLogin />
        </div>
      </section>
    </main>
  );
}
