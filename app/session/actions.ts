"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server"; // adjust if your path/name differs
import { IDLE_COOKIES } from "@/lib/session-policy";

/** Use this as THE logout (manual button, idle timeout). */
export async function endSession(reason?: "timeout") {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  const jar = await cookies();
  IDLE_COOKIES.forEach((n) => jar.delete(n));
  redirect(reason === "timeout" ? "/login?reason=timeout" : "/login");
}
