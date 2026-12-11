import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/ids";
import { lastPageOf } from "@/lib/control-session";

/**
 * GET ?file=<id> — where the last presentation of this file stopped.
 *
 * The Present dialog (components/ControlModal) offers to continue from that
 * slide; /api/control/create then starts the new session there.
 */
export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const id = new URL(req.url).searchParams.get("file");
  // Malformed ids never reach the database.
  if (!isUuid(id)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  // RLS: only the owner's files are visible here; a file in the trash is not presented.
  const { data: file } = await supabase.from("files").select("id").eq("id", id).is("deleted_at", null).maybeSingle();
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });

  // null = there is no earlier position worth offering (never presented, or stopped on slide 1).
  const page = await lastPageOf(supabase, id);
  return NextResponse.json({ page: page > 1 ? page : null }, { headers: { "Cache-Control": "no-store" } });
}
