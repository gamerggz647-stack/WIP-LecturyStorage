import { NextResponse } from "next/server";
import { randomInt } from "crypto";
import { createClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { fileId } = await req.json().catch(() => ({}));
  if (typeof fileId !== "string") return NextResponse.json({ error: "bad request" }, { status: 400 });

  // RLS: only the owner's files are visible here.
  const { data: file } = await supabase
    .from("files")
    .select("id, mime_type")
    .eq("id", fileId)
    .is("deleted_at", null)
    .single();
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (file.mime_type !== "application/pdf") return NextResponse.json({ error: "pdf only for now" }, { status: 415 });

  for (let i = 0; i < 5; i++) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const { data, error } = await supabase
      .from("control_sessions")
      .insert({ file_id: fileId, code })
      .select("id, code")
      .single();
    if (!error) return NextResponse.json(data);
    if (error.code !== "23505") break; // not a code collision
  }
  return NextResponse.json({ error: "could not create session" }, { status: 500 });
}
