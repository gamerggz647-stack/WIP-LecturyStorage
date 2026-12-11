/**
 * Shared limits (upload size, quota, trash retention, page size) and
 * file-type rules.
 *
 * This module must stay import-free: it is bundled into client components
 * (Explorer) as well as server code. Anything that touches next/headers or
 * the server Supabase client must NOT be imported from here.
 */

/**
 * Per-user storage quota (5 GB). Enforced by the DB trigger `files_quota`,
 * which also overwrites size_bytes with the real object size; the browser
 * pre-check against this constant is UX only.
 */
export const QUOTA_BYTES = 5 * 1024 ** 3;

/**
 * Upload size cap: the `lectures` bucket's file size limit (10 MB =
 * 10485760). Keep the two in sync. Size and MIME type are enforced by the
 * bucket, the quota by the DB trigger `files_quota`; the browser checks
 * against these constants are UX only (a clear message before any upload).
 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Days a trashed item stays restorable; the maintenance cron purges it after that. */
export const TRASH_DAYS = 30;

/** Rows per page in file lists; "Show more" adds another page. */
export const PAGE_SIZE = 100;

export type UploadKind = "pdf" | "zip" | "ole" | "text";

export const UPLOAD_TYPES: Record<string, { mime: string; kind: UploadKind }> = {
  pdf: { mime: "application/pdf", kind: "pdf" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "zip" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "zip" },
  doc: { mime: "application/msword", kind: "ole" },
  ppt: { mime: "application/vnd.ms-powerpoint", kind: "ole" },
  txt: { mime: "text/plain", kind: "text" },
};

/**
 * Office documents the server can convert into a PDF for presenting
 * (app/api/convert; needs the Gotenberg service, see docs/configuration.md).
 * Keyed by file extension, value = the MIME type of the source document.
 */
export const CONVERTIBLE_MIME: Record<string, string> = {
  pptx: UPLOAD_TYPES.pptx.mime,
  ppt: UPLOAD_TYPES.ppt.mime,
  docx: UPLOAD_TYPES.docx.mime,
  doc: UPLOAD_TYPES.doc.mime,
};

/** The extension of `name` when it names a convertible document, otherwise null. */
export function convertibleExt(name: string): string | null {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return Object.prototype.hasOwnProperty.call(CONVERTIBLE_MIME, ext) ? ext : null;
}

/** A Storage error that means the bucket's file size limit was hit. */
export function isTooLarge(e: { status?: number; statusCode?: string; code?: string; error?: string; message?: string }): boolean {
  return (
    e.status === 413 ||
    e.statusCode === "413" ||
    e.code === "EntityTooLarge" ||
    /maximum allowed size|too large/i.test(`${e.error ?? ""} ${e.message ?? ""}`)
  );
}

/**
 * Magic-byte check on the file's first 8 KB — the same rules the old upload
 * API route enforced, so a renamed .exe cannot become a "lecture.pdf".
 */
export function sniffMatches(kind: UploadKind, head: Uint8Array): boolean {
  switch (kind) {
    case "pdf":
      return (
        head.length >= 5 &&
        head[0] === 0x25 && // %
        head[1] === 0x50 && // P
        head[2] === 0x44 && // D
        head[3] === 0x46 && // F
        head[4] === 0x2d // -
      );
    case "zip": // OOXML (docx/pptx) files are ZIP containers: "PK\x03\x04"
      return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
    case "ole": // legacy Office (.doc/.ppt) compound files
      return (
        head.length >= 8 &&
        head[0] === 0xd0 &&
        head[1] === 0xcf &&
        head[2] === 0x11 &&
        head[3] === 0xe0 &&
        head[4] === 0xa1 &&
        head[5] === 0xb1 &&
        head[6] === 0x1a &&
        head[7] === 0xe1
      );
    case "text":
      return !head.subarray(0, 8192).includes(0); // no NUL bytes → treat as text
  }
}
