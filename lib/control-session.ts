import type { createClient } from "@/lib/supabase/server";
import { startPage } from "@/lib/remote";

type DB = Awaited<ReturnType<typeof createClient>>;

/**
 * The slide a new presentation of `fileId` starts at: the one the last
 * presentation of this file stopped at (the display and the remote remember it
 * through /api/control/update), or 1 when the file was never presented or the
 * remembered number is unusable.
 *
 * RLS: only the owner's sessions are visible. The sessions are ordered by
 * `expires_at`, which every session writes when it is created.
 */
export async function lastPageOf(supabase: DB, fileId: string): Promise<number> {
  const { data } = await supabase
    .from("control_sessions")
    .select("current_page")
    .eq("file_id", fileId)
    .order("expires_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return startPage(data?.current_page);
}
