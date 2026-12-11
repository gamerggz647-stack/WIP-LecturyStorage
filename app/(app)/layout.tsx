import type { ReactNode } from "react";
import AppShell from "@/components/AppShell";
import { logout } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";

export default function AppLayout({ children }: { children: ReactNode }) {
  // The frame of the app — menu and top bar — shows at once. The name of the
  // signed-in user and the page itself follow as soon as they have been read.
  return (
    <AppShell account={<Account />} logout={logout}>
      {children}
    </AppShell>
  );
}

/** The signed-in user at the bottom of the menu. */
async function Account() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const email = user?.email ?? "";
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold text-primary">
        {(email.trim()[0] ?? "?").toUpperCase()}
      </span>
      <span className="min-w-0 truncate text-sm" title={email}>
        {email}
      </span>
    </div>
  );
}
