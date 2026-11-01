import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { QUOTA_BYTES } from "@/lib/data";

const MAX_FILE_SIZE = 10 * 1024 * 1024;

type Kind = "pdf" | "zip" | "ole" | "text";
const TYPES: Record<string, { mime: string; kind: Kind }> = {
  pdf: { mime: "application/pdf", kind: "pdf" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "zip" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "zip" },
  doc: { mime: "application/msword", kind: "ole" },
  ppt: { mime: "application/vnd.ms-powerpoint", kind: "ole" },
  txt: { mime: "text/plain", kind: "text" },
};

function matches(kind: Kind, bytes: Buffer): boolean {
  switch (kind) {
    case "pdf":
      return bytes.subarray(0, 5).toString("latin1") === "%PDF-";
    case "zip":
      return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    case "ole":
      return bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    case "text":
      return !bytes.subarray(0, 8192).includes(0);
  }
}

function bad(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return bad("Sign in required.", 401);

  const form = await request.formData();
  const file = form.get("file");
  const rawFolderId = new URL(request.url).searchParams.get("folderId") ?? form.get("folderId");
  const folderId = typeof rawFolderId === "string" && rawFolderId ? rawFolderId : null;

  if (!(file instanceof File)) return bad("Choose a file to upload.");
  if (file.size === 0 || file.size > MAX_FILE_SIZE) {
    return bad("Files must be between 1 byte and 10 MB.");
  }

  const name = file.name.trim().replace(/[\/\\]/g, "_");
  if (!name || name.length > 200) return bad("Invalid file name.");
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const type = TYPES[ext];
  if (!type) return bad("Allowed types: PDF, DOCX, PPTX, DOC, PPT, TXT.");

  const bytes = Buffer.from(await file.arrayBuffer());
  if (!matches(type.kind, bytes)) return bad("File content does not match its extension.");

  // Per-user storage quota (trashed files still count until purged). Needs sql/002_storage_used.sql.
  const { data: used } = await supabase.rpc("storage_used");
  if (typeof used === "number" && used + bytes.length > QUOTA_BYTES) {
    return bad("Storage quota exceeded.", 413);
  }

  if (folderId) {
    const { data: folder } = await supabase.from("folders").select("id")
      .eq("id", folderId).is("deleted_at", null).maybeSingle();
    if (!folder) return bad("Folder not found.", 404);
  }

  const id = randomUUID();
  const storagePath = `${user.id}/${id}`;
  const { error: uploadError } = await supabase.storage.from("lectures").upload(storagePath, bytes, {
    contentType: type.mime,
    upsert: false,
  });
  if (uploadError) return bad(uploadError.message, 500);

  const { error: insertError } = await supabase.from("files").insert({
    id,
    folder_id: folderId,
    name,
    storage_path: storagePath,
    size_bytes: bytes.length,
    mime_type: type.mime,
  });
  if (insertError) {
    await supabase.storage.from("lectures").remove([storagePath]);
    return bad(insertError.code === "23505" ? "A file with this name already exists here." : insertError.message);
  }

  return NextResponse.json({ ok: true });
}
