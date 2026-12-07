import { NextResponse } from "next/server";
import { randomInt } from "crypto";
import { createClient } from "@/lib/supabase/server";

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

  const { fileId, deviceId } = await req.json().catch(() => ({}));
  if (typeof fileId !== "string" || typeof deviceId !== "string")
    return NextResponse.json({ error: "bad request" }, { status: 400 });

  // RLS: only the owner's files are visible here.
  const { data: file } = await supabase
    .from("files")
    .select("id, mime_type")
    .eq("id", fileId)
    .is("deleted_at", null)
    .single();
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (!PRESENTABLE.has(file.mime_type))
    return NextResponse.json({ error: "unsupported format" }, { status: 415 });

  // RLS: only this user's devices are visible; the destination must be a screen.
  const { data: device } = await supabase
    .from("devices")
    .select("id, role")
    .eq("id", deviceId)
    .eq("role", "screen")
    .maybeSingle();
  if (!device) return NextResponse.json({ error: "device not found" }, { status: 404 });

  // One active session per screen: presenting again replaces it safely.
  await supabase
    .from("control_sessions")
    .update({ status: "ended" })
    .eq("device_id", deviceId)
    .eq("status", "active");

  // The 6-digit code stays (schema compatibility); the device flow never shows it.
  for (let i = 0; i < 5; i++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const { data, error } = await supabase
      .from("control_sessions")
      .insert({ file_id: fileId, device_id: deviceId, code })
      .select("id")
      .single();
    if (!error) return NextResponse.json(data);
    if (error.code !== "23505") break; // not a code collision
  }
  return NextResponse.json({ error: "could not create session" }, { status: 500 });
}
