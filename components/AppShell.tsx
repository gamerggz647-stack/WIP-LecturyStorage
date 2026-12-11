"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/client";
import { InstallPrompt } from "@/components/Pwa";
import LangSwitcher from "@/components/LangSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import { UploadProvider } from "@/components/Uploads";
import { ToastHost } from "@/components/Toasts";
import {
  IconCap,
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
  <div aria-hidden="true" className="flex animate-pulse items-center gap-3">
    <span className="size-9 shrink-0 rounded-full bg-surface-2" />
    <span className="h-3 w-32 rounded bg-surface-2" />
  </div>
);

export default function AppShell({
  account,
  logout,
  children,
}: {
  /** The signed-in user's picture and e-mail (a server component, read in the background). */
  account: ReactNode;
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
    { key: "home", href: "/", label: t.nav.home, icon: <IconHome className="size-5" /> },
    { key: "files", href: "/files", label: t.nav.myFiles, icon: <IconFolder className="size-5" /> },
    { key: "recent", href: "/recent", label: t.nav.recent, icon: <IconClock className="size-5" /> },
    { key: "starred", href: "/starred", label: t.nav.starred, icon: <IconStar className="size-5" /> },
    { key: "trash", href: "/trash", label: t.nav.trash, icon: <IconTrash className="size-5" /> },
  ];

  return (
    <UploadProvider>
    <div className="flex min-h-screen">
      {open && (
        <button
          type="button"
          aria-label={t.nav.close}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r bg-page p-4 transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2.5 px-2 pb-6 pt-1">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-primary-fg">
            <IconCap className="size-5" />
          </span>
          <span className="text-sm font-semibold leading-tight">
            University
            <br />
            Lecture Storage
          </span>
          <button type="button" onClick={() => setOpen(false)} aria-label={t.nav.close} className="icon-btn ml-auto lg:hidden">
            <IconX className="size-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-1">
          {items.map((i) => (
            <Link
              key={i.key}
              href={i.href}
              aria-current={i.key === active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                i.key === active ? "bg-surface-2 text-primary" : "text-muted hover:bg-surface hover:text-fg"
              }`}
            >
              {i.icon}
              {i.label}
            </Link>
          ))}
        </nav>

        <InstallPrompt />
        <div className="border-t px-2 pt-4">
          <Suspense fallback={accountPlaceholder}>{account}</Suspense>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b bg-page/90 px-4 py-3 backdrop-blur sm:px-8">
          <button type="button" onClick={() => setOpen(true)} aria-label={t.nav.menu} className="icon-btn lg:hidden">
            <IconMenu className="size-5" />
          </button>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <LangSwitcher />
            <ThemeToggle />
            <a href="/scan" aria-label={t.dash.scanQr} title={t.dash.scanQr} className="btn btn-ghost h-8 px-2.5">
              <IconScan className="size-4" />
              <span className="hidden xl:inline">{t.dash.scanQr}</span>
            </a>
            {/* Device role: switch this browser to Big Screen mode (/display). */}
            <a href="/display" aria-label={t.dash.toDisplay} title={t.dash.toDisplay} className="btn btn-ghost h-8 px-2.5">
              <IconMonitor className="size-4" />
              <span className="hidden xl:inline">{t.dash.toDisplay}</span>
            </a>
            <form action={logout}>
              <button className="btn btn-secondary h-8 px-3">
                <IconLogout className="size-4" />
                <span className="hidden sm:inline">{t.dash.logout}</span>
              </button>
            </form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl space-y-8 p-4 sm:p-8">{children}</main>
      </div>
      <ToastHost />
    </div>
    </UploadProvider>
  );
}
