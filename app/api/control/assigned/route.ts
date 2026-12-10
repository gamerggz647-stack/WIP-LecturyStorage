import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";

/**
 * The Big Screen polls this endpoint: it doubles as the presence heartbeat
 * and returns the presentation currently assigned to that screen, including
 * a short-lived signed URL for the file (server-side only).
 *
 * The screen sends `have` = the session id it is already showing. For that
 * session the URL is omitted: minting a new signed URL every 3 s per screen
 * is pure waste. A new or different session always gets one.
 */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const clientId = typeof body?.clientId === "string" && /^[\w-]{8,64}$/.test(body.clientId) ? body.clientId : null;
  if (!clientId) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const have = typeof body?.have === "string" && body.have.length <= 64 ? body.have : null;

  // RLS: only this user's devices are visible.
  const { data: device } = await supabase
    .from("devices")
    .select("id,role")
    .eq("client_id", clientId)
    .maybeSingle();
  if (!device) return NextResponse.json({ session: null });

  // Heartbeat.
  await supabase.from("devices").update({ last_seen: new Date().toISOString() }).eq("id", device.id);

  if (device.role !== "screen") return NextResponse.json({ session: null });

  // RLS: only this user's sessions, only the ones assigned to this screen.
  const { data: s } = await supabase
    .from("control_sessions")
    .select("id,file_id,channel_key,current_page")
    .eq("device_id", device.id)
    .eq("status", "active")
    .gt("expires_at", new Date().toISOString())
    .order("expires_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!s) return NextResponse.json({ session: null });

  const { data: file } = await supabase
    .from("files")
    .select("name,storage_path,mime_type")
    .eq("id", s.file_id)
    .maybeSingle();
  if (!file) return NextResponse.json({ session: null });

  const base = {
    id: s.id,
    channelKey: s.channel_key,
    page: s.current_page,
    name: file.name,
    mime: file.mime_type,
  };
  if (have === s.id) return NextResponse.json({ session: base });

  const { data: signed } = await admin.storage.from("lectures").createSignedUrl(file.storage_path, 4 * 60 * 60);
  if (!signed) return NextResponse.json({ error: "storage error" }, { status: 500 });

  return NextResponse.json({ session: { ...base, url: signed.signedUrl } });
}
