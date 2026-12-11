import { NextResponse } from "next/server";
import { randomBytes, randomInt } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/ids";
import { lastPageOf } from "@/lib/control-session";

const PRESENTABLE = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // `resume` true: continue from the slide the last presentation of this file stopped at.
  const { fileId, deviceId, resume } = await req.json().catch(() => ({}));
  // Malformed ids never reach the database.
  if (!isUuid(fileId) || !isUuid(deviceId)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  // RLS: only the owner's files are visible here.
  const { data: file } = await supabase
    .from("files")
    .select("id, mime_type")
    .eq("id", fileId)
    .is("deleted_at", null)
    .single();
  if (!file)
    return NextResponse.json({ error: "not found", detail: "file not found" }, { status: 404 });
  if (!PRESENTABLE.has(file.mime_type))
    return NextResponse.json({ error: "unsupported format" }, { status: 415 });

  // RLS: only this user's devices are visible; the destination must be a screen.
  const { data: device } = await supabase
    .from("devices")
    .select("id, role")
    .eq("id", deviceId)
    .eq("role", "screen")
    .maybeSingle();
  if (!device)
    return NextResponse.json(
      { error: "device not found", detail: "this screen is not registered anymore" },
      { status: 404 },
    );

  // One active session per screen: presenting again replaces it safely.
  await supabase
    .from("control_sessions")
    .update({ status: "ended" })
    .eq("device_id", deviceId)
    .eq("status", "active");

  // Where to start: the first slide, or (resume) the one the last presentation
  // stopped at. The display limits the number to the file once it has opened it.
  const page = resume === true ? await lastPageOf(supabase, fileId) : 1;

  // `code` is a legacy NOT NULL UNIQUE column left over from the removed
  // 6-digit join flow. Nothing reads it anymore; it is still filled (random,
  // retried on collision) only so inserts keep satisfying the old schema.
  let insertError = "";
  for (let i = 0; i < 5; i++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    // Every session field is written explicitly — never rely on DB defaults.
    // A table whose status/expires_at defaults are missing or wrong makes the
    // row invisible to /control/[id] and /api/control/assigned right after the
    // insert (the phone then lands on a 404 instead of the remote).
    const { data, error } = await supabase
      .from("control_sessions")
      .insert({
        file_id: fileId,
        device_id: deviceId,
        code,
        channel_key: randomBytes(16).toString("hex"),
        current_page: page,
        status: "active",
        expires_at: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(), // matches the 4 h signed file URL
      })
      .select("id,current_page")
      .single();
    if (!error) return NextResponse.json({ id: data.id, page: data.current_page });
    if (error.code !== "23505") {
      // e.g. "Could not find the 'channel_key' column" — the session table
      // does not match what the app writes. sql/005 repairs it.
      insertError = error.message;
      break; // not a code collision
    }
  }
  // The raw database message stays in the server log (it can name tables and
  // columns); the client only learns that the session could not be created.
  console.error(
    "control/create: session insert failed:",
    insertError,
    "— if a column is missing, run sql/005_control_sessions_align.sql",
  );
  return NextResponse.json({ error: "could not create session" }, { status: 500 });
}
