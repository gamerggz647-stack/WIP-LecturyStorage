/**
 * Server side of "Convert to PDF": helpers shared by the list views
 * (lib/data.ts) and the conversion route (app/api/convert). Server-only.
 *
 * A converted PDF is an ordinary row in `files`: same bucket, same
 * `<user id>/<uuid>` path, same quota trigger, same trash, purge, starring and
 * orphan-object cleanup as an uploaded PDF. It additionally names the Office
 * document it was made from in `converted_from`; that document carries the
 * outcome of its last conversion in `convert_status` (sql/007_files_conversion.sql).
 *
 * The conversion itself is NOT durable background work: it runs inside the
 * API request that asked for it. If that request dies (timeout, redeploy),
 * the row stays "pending" until it is older than CONVERT_STALE_MS and is then
 * shown as failed, so the user can simply convert again.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const PDF_MIME = "application/pdf";

/** A "pending" row older than this belongs to a request that no longer runs. */
export const CONVERT_STALE_MS = 2 * 60_000;

/** Wall-clock limit for one conversion (download, Gotenberg, upload). */
export const CONVERT_TIMEOUT_MS = 50_000;

/** True when a Gotenberg service is configured (GOTENBERG_URL, docs/configuration.md). */
export function convertReady(): boolean {
  return /^https?:\/\/\S+$/.test(process.env.GOTENBERG_URL ?? "");
}

/** The Gotenberg route that turns an Office document into a PDF. */
export function convertEndpoint(): string {
  return `${process.env.GOTENBERG_URL!.trim().replace(/\/+$/, "")}/forms/libreoffice/convert`;
}

let lastWarmAt = 0;

/**
 * Wakes the conversion service. A free host puts a service that nobody has
 * used for a while to sleep, and the first request then waits up to a minute
 * for it to start. Asking /health as soon as someone opens the app lets it
 * start while they browse, so the conversion they press later does not pay
 * for the start. At most once a minute per server instance. Never throws.
 */
export async function warmConverter(): Promise<void> {
  if (!convertReady() || Date.now() - lastWarmAt < 60_000) return;
  lastWarmAt = Date.now();
  const base = process.env.GOTENBERG_URL!.trim().replace(/\/+$/, "");
  try {
    await fetch(`${base}/health`, {
      headers: convertAuthHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    /* asleep, starting, or down: the conversion itself reports a real failure */
  }
}

/** The `Authorization` header Gotenberg expects, or {} when the service is not protected by one. */
export function convertAuthHeaders(): Record<string, string> {
  const auth = process.env.GOTENBERG_AUTH?.trim();
  return auth ? { Authorization: auth } : {};
}

/**
 * Name of the PDF made from `name`: "Lecture 1.pptx" -> "Lecture 1.pdf".
 * `n` > 0 adds a suffix, for a folder that already holds a file with that
 * name ("Lecture 1 (PDF).pdf", "Lecture 1 (PDF 2).pdf", ...). The result is
 * never longer than 200 characters, the limit for file names.
 */
export function pdfNameFor(name: string, n = 0): string {
  const dot = name.lastIndexOf(".");
  // ".pptx" (a hidden file name) has an extension but no stem.
  const stem = dot > 0 ? name.slice(0, dot) : dot === 0 ? "" : name;
  const base = stem.trim() || "document";
  const suffix = n === 0 ? "" : n === 1 ? " (PDF)" : ` (PDF ${n})`;
  return base.slice(0, 200 - suffix.length - ".pdf".length).trimEnd() + suffix + ".pdf";
}

export type ConversionInfo = {
  /** the outcome of this file's own last conversion (absent: none, or done) */
  convert_status?: "pending" | "failed";
  /** "pending" for longer than the server would still be working on it */
  convert_stale?: boolean;
  /** the PDF made from this file, when it exists and is not in the trash */
  pdf?: { id: string; name: string };
  /** the PDF made from this file exists, but it is in the trash */
  pdf_trashed?: boolean;
};

type PdfRow = { id: string; name: string; converted_from: string | null; deleted_at: string | null };
type StateRow = { id: string; convert_status: string | null; convert_updated_at: string | null };

let schemaMissingLoggedAt = 0;

/**
 * Conversion state of the given files, by file id. Two small fixed queries
 * for the whole list, whatever its length.
 *
 * Before sql/007 is applied both queries fail ("column does not exist").
 * That is not an error for the caller: the lists then simply show no PDF
 * state, so the application keeps working until the migration is run. The
 * failure is logged once a minute at most, not on every page view.
 */
export async function conversionInfo(supabase: SupabaseClient, ids: string[]): Promise<Map<string, ConversionInfo>> {
  const out = new Map<string, ConversionInfo>();
  const unique = [...new Set(ids)];
  if (!unique.length) return out;

  // Trashed PDFs are read too: the document then says where its PDF is
  // instead of offering a conversion the route would refuse.
  const [pdfs, states] = await Promise.all([
    supabase.from("files").select("id,name,converted_from,deleted_at").in("converted_from", unique),
    supabase.from("files").select("id,convert_status,convert_updated_at").in("id", unique),
  ]);
  if (pdfs.error || states.error) {
    if (Date.now() - schemaMissingLoggedAt > 60_000) {
      schemaMissingLoggedAt = Date.now();
      console.error(
        "conversion state unavailable (run sql/007_files_conversion.sql):",
        pdfs.error?.message ?? states.error?.message,
      );
    }
    return out;
  }

  for (const row of (pdfs.data ?? []) as PdfRow[]) {
    if (!row.converted_from) continue;
    if (row.deleted_at) out.set(row.converted_from, { ...out.get(row.converted_from), pdf_trashed: true });
    else out.set(row.converted_from, { ...out.get(row.converted_from), pdf: { id: row.id, name: row.name } });
  }
  const now = Date.now();
  for (const row of (states.data ?? []) as StateRow[]) {
    if (row.convert_status !== "pending" && row.convert_status !== "failed") continue;
    const updated = row.convert_updated_at ? Date.parse(row.convert_updated_at) : NaN;
    const stale = row.convert_status === "pending" && (!Number.isFinite(updated) || now - updated > CONVERT_STALE_MS);
    out.set(row.id, { ...out.get(row.id), convert_status: row.convert_status, convert_stale: stale });
  }
  return out;
}
