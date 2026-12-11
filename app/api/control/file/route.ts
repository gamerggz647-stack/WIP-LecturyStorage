import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/ids";

/**
 * GET ?session=<id> — a short-lived address of the file a presentation shows.
 *
 * The slide strip of the phone remote (components/ControlPanel) draws its
 * previews from the file itself, so the phone needs the file. Like the Big
 * Screen (app/api/control/assigned) it receives one signed address and
 * nothing else: not the stored path, and no privileged key.
 */

/** As long as the address the Big Screen gets: a presentation lasts up to four hours. */
const SIGNED_SECONDS = 4 * 60 * 60;

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const id = new URL(req.url).searchParams.get("session");
  // Malformed ids never reach the database.
  if (!isUuid(id)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  // RLS: only the owner can read their sessions. Only a running presentation has a file to show.
  const { data: s } = await supabase
    .from("control_sessions")
    .select("id,file_id,status,expires_at")
    .eq("id", id)
    .maybeSingle();
  if (!s || s.status !== "active" || new Date(s.expires_at) < new Date()) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  // RLS: the file must be the user's own as well.
  const { data: file } = await supabase
    .from("files")
    .select("name,mime_type,storage_path")
    .eq("id", s.file_id)
    .maybeSingle();
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });

  const { data: signed } = await admin.storage.from("lectures").createSignedUrl(file.storage_path, SIGNED_SECONDS);
  if (!signed) return NextResponse.json({ error: "storage error" }, { status: 500 });

  // A signed address is not cached: the next remote that opens gets its own.
  return NextResponse.json(
    { url: signed.signedUrl, mime: file.mime_type },
    { headers: { "Cache-Control": "no-store" } },
  );
}
