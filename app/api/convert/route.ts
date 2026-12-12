import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { admin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/ids";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { CONVERTIBLE_MIME, isTooLarge, MAX_UPLOAD_BYTES, sniffMatches } from "@/lib/limits";
import {
  CONVERT_STALE_MS,
  CONVERT_TIMEOUT_MS,
  convertAuthHeaders,
  convertEndpoint,
  convertReady,
  pdfNameFor,
  PDF_MIME,
  warmConverter,
} from "@/lib/conversion";

/**
 * POST { fileId } — turn one of the user's Office documents into a PDF.
 *
 * The result is a normal row in `files` (see lib/conversion.ts). Order of
 * trust, in this direction and never the other way round:
 *
 *   1. the SOURCE is read with the signed-in user's client: RLS makes that
 *      the ownership check, and it happens before anything privileged runs;
 *   2. the source object is then downloaded with the service-role client
 *      (the browser never receives a privileged token or the service URL);
 *   3. the PDF is uploaded and its row inserted with the USER's client, so
 *      the bucket rules, the RLS policies and the quota trigger apply to it
 *      exactly as to a file the user uploads by hand.
 *
 * The conversion runs inside this request (there is no durable job queue):
 * the source row says "pending" while it runs and "done" or "failed" after.
 * A request that dies leaves "pending" behind; after two minutes that counts
 * as failed and converting again is allowed.
 */

const BUCKET = "lectures";
/** A name that is already taken in the folder is retried with a suffix this many times. */
const NAME_ATTEMPTS = 5;

type Db = Awaited<ReturnType<typeof createClient>>;
type PdfRef = { id: string; name: string };
type Existing = { state: "none" } | { state: "live"; pdf: PdfRef } | { state: "trashed" } | { state: "unknown" };

const done = (pdf: PdfRef) => NextResponse.json({ status: "done", pdf });

/**
 * Lets the browser ask whether conversion is offered; the service URL itself
 * stays on the server. The app asks once when it opens, which is also the
 * moment to wake a converter that went to sleep (after the answer is sent).
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const enabled = convertReady();
  if (enabled) after(warmConverter);
  return NextResponse.json({ enabled });
}

/** The PDF that was already made from `fileId`, if any. */
async function existingPdf(db: Db, fileId: string): Promise<Existing> {
  const { data, error } = await db
    .from("files")
    .select("id,name,deleted_at")
    .eq("converted_from", fileId)
    .maybeSingle();
  // "unknown": the column does not exist — sql/007 has not been applied.
  if (error) return { state: "unknown" };
  if (!data) return { state: "none" };
  return data.deleted_at ? { state: "trashed" } : { state: "live", pdf: { id: data.id, name: data.name } };
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!convertReady()) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const { fileId } = await req.json().catch(() => ({}));
  // Malformed ids never reach the database.
  if (!isUuid(fileId)) return NextResponse.json({ error: "bad request" }, { status: 400 });

  const limit = await rateLimit(`convert:${user.id}`, LIMITS.convert.max, LIMITS.convert.windowSeconds);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfter) } },
    );
  }

  // RLS: only the owner's rows are visible, so this is the ownership check.
  const { data: source } = await supabase
    .from("files")
    .select("id,name,folder_id,storage_path,mime_type")
    .eq("id", fileId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!source) return NextResponse.json({ error: "file_not_found" }, { status: 404 });
  const ext = (Object.keys(CONVERTIBLE_MIME) as string[]).find((k) => CONVERTIBLE_MIME[k] === source.mime_type);
  if (!ext) return NextResponse.json({ error: "unsupported" }, { status: 415 });

  const setSource = (convert_status: "done" | "failed") =>
    supabase
      .from("files")
      .update({ convert_status, convert_updated_at: new Date().toISOString() })
      .eq("id", fileId);
  // The status is advisory (the PDF row is the truth): a failed status write
  // is logged, never turned into an error for the user.
  const fail = async (code: string, status: number) => {
    const { error } = await setSource("failed");
    if (error) console.error("convert: could not record the failure:", error.message);
    return NextResponse.json({ error: code }, { status });
  };

  // A PDF for this document already exists (double tap, retry after a lost reply).
  const before = await existingPdf(supabase, fileId);
  if (before.state === "live") {
    await setSource("done");
    return done(before.pdf);
  }
  if (before.state === "trashed") return NextResponse.json({ error: "in_trash" }, { status: 409 });
  if (before.state === "unknown") return NextResponse.json({ error: "migration_required" }, { status: 503 });

  // Claim the conversion. The condition is evaluated by the database, so two
  // requests for the same file cannot both claim it: the second one matches
  // no row and is told that a conversion is already running. A "pending"
  // older than the stale window can be claimed again (its request is gone).
  const now = new Date();
  const staleBefore = new Date(now.getTime() - CONVERT_STALE_MS).toISOString();
  const { data: claimed, error: claimErr } = await supabase
    .from("files")
    .update({ convert_status: "pending", convert_updated_at: now.toISOString() })
    .eq("id", fileId)
    .or(`convert_status.is.null,convert_status.neq.pending,convert_updated_at.lt."${staleBefore}"`)
    .select("id");
  if (claimErr) {
    console.error("convert: claim failed:", claimErr.message);
    return NextResponse.json(
      { error: claimErr.code === "PGRST204" ? "migration_required" : "failed" },
      { status: 503 },
    );
  }
  if (!claimed?.length) return NextResponse.json({ error: "in_progress" }, { status: 409 });

  // 1) The source object. Privileged, but only after the row above proved it belongs to this user.
  const { data: blob, error: dlErr } = await admin.storage.from(BUCKET).download(source.storage_path);
  if (dlErr || !blob) {
    console.error("convert: source download failed:", dlErr?.message);
    return await fail("source_unavailable", 502);
  }

  // 2) Gotenberg. The timer bounds the whole exchange, reading the PDF included.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CONVERT_TIMEOUT_MS);
  let pdf: Blob;
  try {
    const form = new FormData();
    // The extension only lets Gotenberg accept the file; LibreOffice reads the real format.
    form.append("files", new File([blob], `source.${ext}`, { type: source.mime_type }));
    const res = await fetch(convertEndpoint(), {
      method: "POST",
      headers: convertAuthHeaders(),
      body: form,
      signal: ctl.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("convert: conversion service answered", res.status);
      await res.body?.cancel();
      return await fail("convert_failed", 502);
    }
    pdf = await res.blob();
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    console.error("convert: conversion service request failed:", aborted ? "timeout" : e);
    return await fail(aborted ? "timeout" : "unreachable", aborted ? 504 : 502);
  } finally {
    clearTimeout(timer);
  }
  // The service answers 200 with a PDF; anything else (an error page, JSON)
  // is not stored. The check reads the bytes, not the Content-Type header.
  const head = new Uint8Array(await pdf.slice(0, 8).arrayBuffer());
  if (!sniffMatches("pdf", head)) {
    console.error("convert: the conversion service did not return a PDF");
    return await fail("convert_failed", 502);
  }
  // The PDF has to fit the bucket like any other upload.
  if (pdf.size > MAX_UPLOAD_BYTES) return await fail("too_large", 413);

  // 3) Store it exactly like an upload: object first, then the row, both as the user.
  const id = randomUUID();
  const path = `${user.id}/${id}`;
  // Never leave an orphaned storage object behind a failed row.
  const remove = async () => {
    const { error } = await supabase.storage.from(BUCKET).remove([path]);
    if (error) console.error("convert: could not remove the stored object:", error.message);
  };
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, pdf, {
    contentType: PDF_MIME,
    upsert: false,
  });
  if (upErr) {
    console.error("convert: storage upload failed:", upErr.message);
    return await fail(isTooLarge(upErr) ? "too_large" : "upload_failed", isTooLarge(upErr) ? 413 : 502);
  }

  let inserted: PdfRef | null = null;
  for (let n = 0; n < NAME_ATTEMPTS && !inserted; n++) {
    const name = pdfNameFor(source.name, n);
    const { error: insErr } = await supabase.from("files").insert({
      id,
      folder_id: source.folder_id,
      name,
      storage_path: path,
      size_bytes: pdf.size,
      mime_type: PDF_MIME,
      converted_from: fileId,
    });
    if (!insErr) {
      inserted = { id, name };
    } else if (insErr.code === "23505") {
      // Either the name is taken in this folder, or a request that ran at the
      // same time just inserted the PDF for this document (the unique index).
      const rival = await existingPdf(supabase, fileId);
      if (rival.state !== "none" && rival.state !== "unknown") {
        await remove();
        if (rival.state === "live") {
          await setSource("done");
          return done(rival.pdf);
        }
        return NextResponse.json({ error: "in_trash" }, { status: 409 });
      }
    } else {
      console.error("convert: files row:", insErr.code ?? "", insErr.message);
      await remove();
      if (/quota/i.test(insErr.message ?? "")) return await fail("quota_exceeded", 409);
      if (insErr.code === "PGRST204") return NextResponse.json({ error: "migration_required" }, { status: 503 });
      return await fail("upload_failed", 502);
    }
  }
  if (!inserted) {
    await remove();
    return await fail("name_taken", 409);
  }

  await setSource("done");
  return done(inserted);
}
