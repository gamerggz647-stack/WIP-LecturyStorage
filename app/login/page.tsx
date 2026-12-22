import { Suspense } from "react";
import Link from "next/link";
import { login } from "@/app/login/actions";
import QrLogin from "@/components/QrLogin";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import PasswordField from "@/components/PasswordField";
import { LogoMark, Wordmark } from "@/components/Logo";
import { LoginSkeleton } from "@/components/Skeleton";
import { IconMail } from "@/components/Icons";
import { getT } from "@/lib/i18n/server";

type SP = Promise<{ error?: string | string[]; reason?: string | string[] }>;
const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);

export default function LoginPage({ searchParams }: { searchParams: SP }) {
  return (
    <Suspense fallback={<LoginSkeleton />}>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * A leaf drawn as a few lines: the outline, the midrib and the veins. It is
 * the only picture on the login page, and it is built from numbers, not from
 * an image file. Each vein leaves the midrib and ends just inside the outline,
 * a little further toward the tip, as veins do.
 */
type Pt = [number, number];
const BASE: Pt = [24, 376];
const TIP: Pt = [376, 24];
/** Point at `u` (0 to 1) on the cubic curve p0 p1 p2 p3. */
function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, u: number): Pt {
  const v = 1 - u;
  const k = [v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u];
  return [0, 1].map((i) => k[0] * p0[i] + k[1] * p1[i] + k[2] * p2[i] + k[3] * p3[i]) as Pt;
}

function LeafLines({ className }: { className?: string }) {
  const edges: [Pt, Pt][] = [
    [[24, 170], [170, 24]], // upper-left edge
    [[230, 376], [376, 230]], // lower-right edge
  ];
  const veins = [0.12, 0.23, 0.34, 0.45, 0.56, 0.67, 0.78]
    .map((t) => {
      const m: Pt = [BASE[0] + (TIP[0] - BASE[0]) * t, BASE[1] + (TIP[1] - BASE[1]) * t];
      return edges
        .map(([c1, c2]) => {
          const end = bezier(BASE, c1, c2, TIP, Math.min(0.97, t + 0.17));
          const x = m[0] + (end[0] - m[0]) * 0.88;
          const y = m[1] + (end[1] - m[1]) * 0.88;
          return `M${m[0].toFixed(1)} ${m[1].toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join("");
    })
    .join("");
  return (
    <svg viewBox="0 0 400 400" fill="none" stroke="var(--ink-line)" strokeWidth="1.5" strokeLinecap="round" className={className} aria-hidden="true" focusable="false">
      <path d="M24 376C24 170 170 24 376 24C376 230 230 376 24 376Z" />
      <path d="M24 376 376 24" />
      <path d={veins} />
    </svg>
  );
}

async function LoginContent({ searchParams }: { searchParams: SP }) {
  const { t } = await getT();
  const params = await searchParams;
  const error = first(params.error);
  const timedOut = first(params.reason) === "timeout";

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-ink-fg lg:flex">
        <div className="flex items-center gap-2.5">
          <LogoMark className="size-8" />
          <Wordmark className="text-xl" />
        </div>
        <div className="relative z-10 max-w-md">
          <p className="font-serif text-4xl font-semibold leading-tight tracking-tight">{t.login.tagline}</p>
          <p className="mt-4 text-ink-muted">{t.login.taglineSub}</p>
        </div>
        <LeafLines className="pointer-events-none absolute -right-20 -top-16 size-[30rem]" />
      </aside>

      <section className="flex items-center justify-center p-6">
        <div className="fixed right-4 top-4 z-[100] flex items-center gap-2">
          <LangSwitcher />
          <ThemeToggle />
        </div>

        <div className="relative z-0 w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <LogoMark className="size-8" />
            <Wordmark className="text-xl" />
          </div>
          <h1 className="page-title">{t.login.submit}</h1>
          <p className="mt-2 text-sm text-muted">{t.login.subtitle}</p>

          {timedOut && (
            <p role="status" className="mt-5 rounded-lg border bg-surface-2 px-3 py-2 text-sm">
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
                <input id="email" name="email" type="email" autoComplete="email" required className="input pl-10" />
              </div>
            </div>
            <PasswordField label={t.login.password} />
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <button className="btn btn-primary w-full">{t.login.submit}</button>
          </form>

          <div className="my-7 flex items-center gap-3">
            <span className="h-px flex-1 bg-line" />
            <span className="eyebrow">{t.login.orPhone}</span>
            <span className="h-px flex-1 bg-line" />
          </div>
          <QrLogin />

          <p className="mt-8 text-center text-sm">
            <Link href="/guest" className="font-medium underline underline-offset-4">
              {t.guest.link}
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
