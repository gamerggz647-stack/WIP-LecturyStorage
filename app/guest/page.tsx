import Link from "next/link";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { LogoMark, Wordmark } from "@/components/Logo";
import { IconMonitor } from "@/components/Icons";
import { getT } from "@/lib/i18n/server";

/**
 * Guest mode, for people without an account: this device is either the Big
 * Screen of a temporary room or a phone that joins one.
 */
export default async function GuestPage() {
  const { t } = await getT();
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="fixed left-4 top-4 flex items-center gap-2.5">
        <LogoMark className="size-7" />
        <Wordmark />
      </div>
      <div className="fixed right-4 top-4 flex items-center gap-2">
        <LangSwitcher />
        <ThemeToggle />
      </div>

      <section className="w-full max-w-md space-y-6">
        <div>
          <p className="eyebrow">{t.guest.title}</p>
          <h1 className="page-title mt-2">{t.role.title}</h1>
          <p className="mt-3 text-muted">{t.guest.subtitle}</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/guest/screen" className="rounded-lg border bg-surface p-4 transition-colors hover:border-muted">
            <IconMonitor className="size-6" />
            <p className="mt-3 font-semibold">{t.guest.asScreen}</p>
            <p className="mt-1 text-sm text-muted">{t.guest.asScreenHint}</p>
          </Link>
          <Link href="/guest/phone" className="rounded-lg border bg-surface p-4 transition-colors hover:border-muted">
            <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
              <path d="M11 18.5h2" />
            </svg>
            <p className="mt-3 font-semibold">{t.guest.asPhone}</p>
            <p className="mt-1 text-sm text-muted">{t.guest.asPhoneHint}</p>
          </Link>
        </div>

        <Link href="/login" className="btn btn-ghost w-full">
          {t.guest.back}
        </Link>
      </section>
    </main>
  );
}
