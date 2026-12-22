import type { ReactNode } from "react";
import AppShell from "@/components/AppShell";
import { logout } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";
import { loadStorage } from "@/lib/data";
import { formatSize } from "@/lib/format";
import { getT } from "@/lib/i18n/server";

export default function AppLayout({ children }: { children: ReactNode }) {
  // The frame of the app — menu and top bar — shows at once. The name of the
  // signed-in user, the storage meter and the page itself follow as soon as
  // they have been read.
  return (
    <AppShell account={<Account />} storage={<Storage />} logout={logout}>
      {children}
    </AppShell>
  );
}

/** The signed-in user at the bottom of the menu. */
async function Account() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims.email === "string" ? data.claims.email : "";
  return (
    <div className="flex items-center gap-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface-2 text-sm font-semibold">
        {(email.trim()[0] ?? "?").toUpperCase()}
      </span>
      <span className="min-w-0 truncate text-sm" title={email}>
        {email}
      </span>
    </div>
  );
}

/** How much of the storage quota is in use. */
async function Storage() {
  const [{ t }, { bytes, quota }] = await Promise.all([getT(), loadStorage()]);
  const share = quota ? Math.min(1, bytes / quota) : 0;
  const text = t.nav.storageUsed.replace("{used}", formatSize(bytes) || "0 B").replace("{total}", formatSize(quota));
  return (
    <div className="rounded-lg border bg-page p-3">
      <p className="text-xs font-semibold">{t.nav.storage}</p>
      <div
        role="progressbar"
        aria-label={t.nav.storage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
        className="mt-2 h-1.5 overflow-hidden rounded-sm bg-surface-2"
      >
        <div className={`h-full ${share > 0.9 ? "bg-danger" : "bg-primary"}`} style={{ width: `${share * 100}%` }} />
      </div>
      <p className="mt-1.5 text-xs text-muted tabular-nums">{text}</p>
    </div>
  );
}
