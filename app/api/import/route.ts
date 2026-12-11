import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/ids";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { isTooLarge, MAX_UPLOAD_BYTES, QUOTA_BYTES, UPLOAD_TYPES } from "@/lib/limits";
import { fileName, nameStem } from "@/lib/import/detect";
import { filenameFromDisposition, MAX_LINK_LENGTH, resolveImport } from "@/lib/import/providers";
import { documentFormat } from "@/lib/import/format";
import { safeFetch, type FetchFailure } from "@/lib/import/safe-fetch";

/**
 * POST { url, folderId } — store the document behind a public link as a
 * normal file of the signed-in user ("Paste a link" in the library).
 *
 * The link is never opened as it is pasted. In this order:
 *
 *   1. lib/import/providers.ts reads it as a description of a file (the id of
 *      a Google Drive file, a OneDrive sharing link…) and builds the address
 *      the app will request itself, with the list of hosts that provider may
 *      answer from. Links that need the user's own login (Canva, Canvas) are
 *      answered with an instruction instead of a download.
 *   2. lib/import/safe-fetch.ts downloads it: https only, every address of
 *      every hop is checked to be public and the connection is made to that
 *      checked address only (SSRF and DNS rebinding), redirects are limited
 *      and each one is checked again, and the size is a hard stop.
 *   3. The bytes decide what the file is: the first bytes must be a PDF, a
 *      ZIP or an OLE container, and a ZIP or OLE container must hold the part
 *      that makes it a Word or PowerPoint document. A login page or an error
 *      page returned with status 200 is refused here. The name and the
 *      address of the download prove nothing.
 *   4. Object and row are written with the signed-in user's client, exactly
 *      like an upload from the browser: the bucket rules, the RLS policies
 *      and the quota trigger apply, and no privileged key is involved.
 */

const BUCKET = "lectures";
/** For the whole download, redirects and body included. */
const IMPORT_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
/** A name that is already taken in the folder is retried with a suffix this many times. */
const NAME_ATTEMPTS = 5;

/** What the app answers for each way a download can fail. */
const FETCH_ANSWER: Record<FetchFailure, { status: number; error: string }> = {
  // The address was built by the app, so it could not be parsed only if a redirect was malformed.
  invalid_url: { status: 502, error: "failed" },
  https_only: { status: 400, error: "https_only" },
  // A redirect left the hosts of the provider, or led to a private or internal address.
  host_not_allowed: { status: 403, error: "blocked" },
  blocked_address: { status: 403, error: "blocked" },
  dns_failed: { status: 502, error: "failed" },
  not_found: { status: 404, error: "not_found" },
  private_link: { status: 403, error: "private_link" },
  too_many_redirects: { status: 502, error: "too_many_redirects" },
  timeout: { status: 504, error: "timeout" },
  too_large: { status: 413, error: "too_large" },
  network: { status: 502, error: "failed" },
};

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  const url = body?.url;
  const folderId = body?.folderId ?? null;
  // The shape of the request is checked here; what the link means is checked by resolveImport().
  if (typeof url !== "string" || !url.trim() || url.length > MAX_LINK_LENGTH) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  // Malformed ids never reach the database.
  if (folderId !== null && !isUuid(folderId)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  // Each import makes the server download a file from the internet.
  const limit = await rateLimit(`import:${user.id}`, LIMITS.import.max, LIMITS.import.windowSeconds);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
    );
  }

  const plan = resolveImport(url);
  if (plan.kind === "error") return NextResponse.json({ error: plan.code }, { status: 400 });
  if (plan.kind === "manual") return NextResponse.json({ error: "manual_download", provider: plan.provider }, { status: 400 });

  // RLS: only the owner's folders are visible, so this is the ownership check.
  if (folderId) {
    const { data: folder } = await supabase
      .from("folders")
      .select("id")
      .eq("id", folderId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!folder) return NextResponse.json({ error: "folder_not_found" }, { status: 404 });
  }

  // 1) The download, checked on every hop (lib/import/safe-fetch.ts).
  const fetched = await safeFetch(plan.url, {
    hosts: plan.hosts,
    maxBytes: MAX_UPLOAD_BYTES,
    timeoutMs: IMPORT_TIMEOUT_MS,
    maxRedirects: MAX_REDIRECTS,
  });
  if (!fetched.ok) {
    // The code only: the address of the download is not written to the log.
    console.error("import: download failed:", fetched.code);
    const answer = FETCH_ANSWER[fetched.code];
    return NextResponse.json({ error: answer.error }, { status: answer.status });
  }
  const { bytes, disposition } = fetched;

  // 2) What came back decides whether it is stored, and under which type.
  const format = documentFormat(bytes);
  if ("error" in format) return NextResponse.json({ error: format.error }, { status: 415 });
  const type = UPLOAD_TYPES[format.ext];
  if (!type) return NextResponse.json({ error: "unsupported" }, { status: 415 });
  // The name is a label: it is taken from the server's header or the link, and
  // the extension always follows the bytes.
  const stem = nameStem(filenameFromDisposition(disposition) ?? plan.filename);

  // 3) Stored exactly like an upload: object first, then the row, both as the user.
  const { data: used } = await supabase.rpc("storage_used");
  if (typeof used === "number" && used + bytes.byteLength > QUOTA_BYTES) {
    return NextResponse.json({ error: "quota_exceeded" }, { status: 409 });
  }

  const id = randomUUID();
  const path = `${user.id}/${id}`;
  // Never leave an orphaned storage object behind a failed row.
  const remove = async () => {
    const { error } = await supabase.storage.from(BUCKET).remove([path]);
    if (error) console.error("import: could not remove the stored object:", error.message);
  };
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, new Blob([bytes], { type: type.mime }), {
    contentType: type.mime,
    upsert: false,
  });
  if (upErr) {
    console.error("import: storage upload failed:", upErr.message);
    return NextResponse.json({ error: isTooLarge(upErr) ? "too_large" : "upload_failed" }, { status: isTooLarge(upErr) ? 413 : 502 });
  }

  // The object is stored under an id, so a name that is taken costs only the row, not the upload.
  for (let n = 0; n < NAME_ATTEMPTS; n++) {
    const name = fileName(stem, format.ext, n);
    const { error: insErr } = await supabase.from("files").insert({
      id,
      folder_id: folderId,
      name,
      storage_path: path,
      size_bytes: bytes.byteLength,
      mime_type: type.mime,
    });
    if (!insErr) return NextResponse.json({ id, name, size: bytes.byteLength });
    if (insErr.code !== "23505") {
      console.error("import: files row:", insErr.code ?? "", insErr.message);
      await remove();
      // The quota trigger refuses the row (it also runs when the check above saw no total).
      const quota = /quota/i.test(insErr.message ?? "");
      return NextResponse.json({ error: quota ? "quota_exceeded" : "upload_failed" }, { status: quota ? 409 : 502 });
    }
  }
  await remove();
  return NextResponse.json({ error: "upload_failed" }, { status: 502 });
}
