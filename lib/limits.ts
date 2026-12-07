/**
 * Shared upload limits and file-type rules.
 *
 * This module must stay import-free: it is bundled into client components
 * (Explorer) as well as server code. Anything that touches next/headers or
 * the server Supabase client must NOT be imported from here.
 */

/** Per-user storage quota (display only; enforcement happens at insert time). */
export const QUOTA_BYTES = 5 * 1024 ** 3;

/**
 * Upload size cap. 50 MB is the ceiling for Supabase standard uploads —
 * larger objects would need the resumable (tus) API. Files are uploaded
 * browser → Supabase Storage directly, so no platform request-body limit
 * (e.g. Vercel's 4.5 MB serverless cap) applies.
 */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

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
