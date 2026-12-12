"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { InstallPrompt } from "@/components/Pwa";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { LogoMark, Wordmark } from "@/components/Logo";
import { UploadProvider } from "@/components/Uploads";
import { ToastHost } from "@/components/Toasts";
import {
  IconClock,
  IconFolder,
  IconHome,
  IconLogout,
  IconMenu,
  IconMonitor,
  IconScan,
  IconStar,
  IconTrash,
  IconX,
} from "@/components/Icons";

type Key = "home" | "files" | "recent" | "starred" | "trash";

function activeKey(path: string): Key {
  if (path.startsWith("/files") || path.startsWith("/folder")) return "files";
  if (path.startsWith("/recent")) return "recent";
  if (path.startsWith("/starred")) return "starred";
  if (path.startsWith("/trash")) return "trash";
  return "home";
}

/** The signed-in user's picture and name while they are being read. */
const accountPlaceholder = (
  <div aria-hidden="true" className="flex animate-pulse items-center gap-2.5">
    <span className="size-8 shrink-0 rounded-md bg-surface-2" />
    <span className="h-3 w-28 rounded bg-surface-2" />
  </div>
);

/** The storage meter while it is being read. */
const storagePlaceholder = (
  <div aria-hidden="true" className="animate-pulse rounded-lg border bg-page p-3">
    <span className="block h-3 w-16 rounded bg-surface-2" />
    <span className="mt-2.5 block h-1.5 rounded-sm bg-surface-2" />
    <span className="mt-2 block h-3 w-24 rounded bg-surface-2" />
  </div>
);

export default function AppShell({
  account,
  storage,
  logout,
  children,
}: {
  /** The signed-in user's picture and e-mail (a server component, read in the background). */
  account: ReactNode;
  /** The storage meter (a server component, read in the background). */
  storage: ReactNode;
  logout: () => Promise<void>;
  children: ReactNode;
}) {
  const t = useT();
  const pathname = usePathname();
  // The mobile drawer stays open only on the page where it was opened, so
  // navigating closes it (no setState-in-effect needed).
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);
  const active = activeKey(pathname);

  const items: { key: Key; href: string; label: string; icon: ReactNode }[] = [
    { key: "home", href: "/", label: t.nav.home, icon: <IconHome className="size-[1.125rem]" /> },
    { key: "files", href: "/files", label: t.nav.myFiles, icon: <IconFolder className="size-[1.125rem]" /> },
    { key: "recent", href: "/recent", label: t.nav.recent, icon: <IconClock className="size-[1.125rem]" /> },
    { key: "starred", href: "/starred", label: t.nav.starred, icon: <IconStar className="size-[1.125rem]" /> },
    { key: "trash", href: "/trash", label: t.nav.trash, icon: <IconTrash className="size-[1.125rem]" /> },
  ];

  return (
    <UploadProvider>
      <div className="flex min-h-screen">
        {open && (
          <button
            type="button"
            aria-label={t.nav.close}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          />
        )}

        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col overflow-y-auto border-r bg-surface px-3 py-4 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
            open ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex items-center gap-2.5 px-2 pb-5 pt-0.5">
            <LogoMark className="size-7 shrink-0" />
            <Wordmark />
            <button type="button" onClick={() => setOpen(false)} aria-label={t.nav.close} className="icon-btn ml-auto lg:hidden">
              <IconX className="size-4" />
            </button>
          </div>

          <nav aria-label={t.nav.menu} className="space-y-0.5">
            {items.map((i) => (
              <Link key={i.key} href={i.href} aria-current={i.key === active ? "page" : undefined} className="nav-link">
                {i.icon}
                {i.label}
              </Link>
            ))}
          </nav>

          <p className="eyebrow mb-1.5 mt-6 px-3">{t.nav.devices}</p>
          <nav aria-label={t.nav.devices} className="space-y-0.5">
            {/* Device role: switch this browser to Big Screen mode (/display). */}
            <a href="/display" className="nav-link">
              <IconMonitor className="size-[1.125rem]" />
              {t.dash.toDisplay}
            </a>
            <a href="/scan" className="nav-link" title={t.dash.scanQr}>
              <IconScan className="size-[1.125rem]" />
              {t.nav.signInDevice}
            </a>
          </nav>

          <div className="mt-auto space-y-3 pt-6">
            <InstallPrompt />
            <Suspense fallback={storagePlaceholder}>{storage}</Suspense>
            <div className="flex items-center justify-between gap-2 px-0.5">
              <LangSwitcher />
              <ThemeToggle direction="up" align="end" />
            </div>
            <div className="flex items-center gap-2 border-t pt-3">
              <div className="min-w-0 flex-1">
                <Suspense fallback={accountPlaceholder}>{account}</Suspense>
              </div>
              <form action={logout}>
                <button className="icon-btn" aria-label={t.dash.logout} title={t.dash.logout}>
                  <IconLogout className="size-4" />
                </button>
              </form>
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 flex h-12 items-center gap-3 border-b bg-page px-4 lg:hidden">
            <button type="button" onClick={() => setOpen(true)} aria-label={t.nav.menu} className="icon-btn -ml-1.5">
              <IconMenu className="size-5" />
            </button>
            <LogoMark className="size-6" />
            <Wordmark />
          </header>
          <main className="mx-auto w-full max-w-5xl space-y-8 p-4 sm:p-8">{children}</main>
        </div>
        <ToastHost />
      </div>
    </UploadProvider>
  );
}
