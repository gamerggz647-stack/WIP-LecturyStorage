import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { admin } from "@/lib/supabase/admin";
import { PDF_MIME } from "@/lib/conversion";
import { isUuid } from "@/lib/ids";

/**
 * GET ?file=<id> — the address of a PDF, for the first-page picture of its
 * row in the file list (components/FileThumb).
 *
 * The picture is drawn in the browser by pdf.js, so the browser needs the file
 * itself. As everywhere else, it receives one signed address and nothing else:
 * not the stored path, and no privileged key.
 */

/** The first page is read within seconds of the request: the address lives only a little longer. */
const SIGNED_SECONDS = 2 * 60;

export async function GET(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const id = new URL(req.url).searchParams.get("file");
  // Malformed ids never reach the database.
  if (!isUuid(id)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  // RLS: only the owner's files are visible here. A file in the trash has no preview.
  const { data: file } = await supabase
    .from("files")
    .select("id,mime_type,storage_path")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });
  // The type comes from the database, not from the name the user typed.
  if (file.mime_type !== PDF_MIME) return NextResponse.json({ error: "unsupported format" }, { status: 415 });

  const { data: signed } = await admin.storage.from("lectures").createSignedUrl(file.storage_path, SIGNED_SECONDS);
  if (!signed) return NextResponse.json({ error: "storage error" }, { status: 500 });

  // A signed address is not cached: the next list that asks gets its own.
  return NextResponse.json({ url: signed.signedUrl }, { headers: { "Cache-Control": "no-store" } });
}
