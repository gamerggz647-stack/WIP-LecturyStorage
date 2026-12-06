import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { sessionId, page, end } = await req.json().catch(() => ({}));
  if (typeof sessionId !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });

  const patch: Record<string, unknown> = {};
  if (Number.isInteger(page) && page >= 1) patch.current_page = page;
  if (end === true) patch.status = "ended";
  if (!Object.keys(patch).length) return NextResponse.json({ error: "nothing to update" }, { status: 400 });

  // RLS: only the owner can update.
  const { data } = await supabase
    .from("control_sessions")
    .update(patch)
    .eq("id", sessionId)
    .eq("status", "active")
    .select("id");
  if (!data?.length) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
