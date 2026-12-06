import { NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";

// Best-effort limiter (per server instance). Replace with a table-based one before wide rollout.
const hits = new Map<string, { n: number; t: number }>();
function limited(ip: string) {
  const now = Date.now();
  if (hits.size > 500) for (const [k, v] of hits) if (now - v.t > 10 * 60_000) hits.delete(k); // don't grow forever
  const h = hits.get(ip);
  if (!h || now - h.t > 10 * 60_000) {
    hits.set(ip, { n: 1, t: now });
    return false;
  }
  return ++h.n > 10; // 10 tries / 10 min
}

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "?";
  if (limited(ip)) return NextResponse.json({ error: "too many attempts" }, { status: 429 });

  const { code } = await req.json().catch(() => ({}));
  if (typeof code !== "string" || !/^\d{6}$/.test(code))
    return NextResponse.json({ error: "bad code" }, { status: 400 });

  const { data: s } = await admin
    .from("control_sessions")
    .select("id, file_id, channel_key, current_page")
    .eq("code", code)
    .eq("status", "active")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (!s) return NextResponse.json({ error: "invalid code" }, { status: 404 });

  const { data: file } = await admin.from("files").select("name, storage_path").eq("id", s.file_id).single();
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });

  const { data: signed } = await admin.storage.from("lectures").createSignedUrl(file.storage_path, 4 * 60 * 60);
  if (!signed) return NextResponse.json({ error: "storage error" }, { status: 500 });

  return NextResponse.json({
    sessionId: s.id,
    channelKey: s.channel_key,
    page: s.current_page,
    name: file.name,
    url: signed.signedUrl,
  });
}
