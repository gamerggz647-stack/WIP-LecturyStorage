import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";

const MAX = 10 * 1024 * 1024;

type Kind = "pdf" | "zip" | "ole" | "text";
const TYPES: Record<string, { mime: string; kind: Kind }> = {
  pdf: { mime: "application/pdf", kind: "pdf" },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "zip",
  },
  pptx: {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "zip",
  },
  doc: { mime: "application/msword", kind: "ole" },
  ppt: { mime: "application/vnd.ms-powerpoint", kind: "ole" },
  txt: { mime: "text/plain", kind: "text" },
};

function matches(kind: Kind, b: Buffer): boolean {
  switch (kind) {
    case "pdf":
      return b.subarray(0, 5).toString("latin1") === "%PDF-";
    case "zip":
      return b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;
    case "ole":
      return b
        .subarray(0, 8)
        .equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    case "text":
      return !b.subarray(0, 8192).includes(0);
  }
}

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return bad("Not logged in.", 401);

  const form = await req.formData();
  const file = form.get("file");
  const folderRaw = form.get("folderId");
  const folderId =
    typeof folderRaw === "string" && folderRaw ? folderRaw : null;

  if (!(file instanceof File)) return bad("No file.");
  if (file.size === 0 || file.size > MAX)
    return bad("File must be between 1 byte and 10 MB.");

  const name = file.name.trim().replace(/[\/\\]/g, "_");
  if (!name || name.length > 255) return bad("Invalid file name.");

  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const type = TYPES[ext];
  if (!type) return bad("Allowed types: PDF, DOCX, PPTX, DOC, PPT, TXT.");

  const buf = Buffer.from(await file.arrayBuffer());
  if (!matches(type.kind, buf))
    return bad("File content does not match its extension.");

  if (folderId) {
    const { data } = await supabase
      .from("folders")
      .select("id")
      .eq("id", folderId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!data) return bad("Folder not found.");
  }

  const id = randomUUID();
  const path = `${user.id}/${id}`;

  const { error: upErr } = await supabase.storage
    .from("lectures")
    .upload(path, buf, { contentType: type.mime, upsert: false });
  if (upErr) return bad(upErr.message, 500);

  const { error: dbErr } = await supabase.from("files").insert({
    id,
    folder_id: folderId,
    name,
    storage_path: path,
    size_bytes: buf.length,
    mime_type: type.mime,
  });
  if (dbErr) {
    await supabase.storage.from("lectures").remove([path]);
    return bad(
      dbErr.code === "23505"
        ? "A file with this name already exists here."
        : dbErr.message
    );
  }

  return NextResponse.json({ ok: true });
}