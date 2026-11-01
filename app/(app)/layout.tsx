import { Suspense, type ReactNode } from "react";
import AppShell from "@/components/AppShell";
import { logout } from "@/app/login/actions";
import { createClient } from "@/lib/supabase/server";

async function Shell({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return (
    <AppShell email={user?.email ?? ""} logout={logout}>
      {children}
    </AppShell>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}
